package artifact

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"unicode/utf8"
)

// 契约只使用下列 JSON Schema 子集。构建时会先做结构校验：未知关键字、
// 关键字类型错误、非法 pattern 或悬空 $ref 都直接报错，避免约束被静默跳过。
var schemaKeywords = map[string]bool{
	"$schema":              true,
	"$id":                  true,
	"$defs":                true,
	"$ref":                 true,
	"type":                 true,
	"const":                true,
	"enum":                 true,
	"properties":           true,
	"required":             true,
	"additionalProperties": true,
	"items":                true,
	"minItems":             true,
	"uniqueItems":          true,
	"minLength":            true,
	"pattern":              true,
	"minProperties":        true,
	"minimum":              true,
	"description":          true,
	"title":                true,
}

var schemaTypes = map[string]bool{
	"object":  true,
	"array":   true,
	"string":  true,
	"integer": true,
	"number":  true,
	"boolean": true,
	"null":    true,
}

// validateJSONAgainstSchema validates data against a contract schema under base.
// It implements the JSON Schema subset used by contracts/*.schema.json:
// type, const, enum, properties, required, additionalProperties, items,
// minItems, uniqueItems, minLength, pattern, minProperties, minimum and local $ref.
func validateJSONAgainstSchema(base, schemaRel, label string, data []byte) error {
	schema, err := loadSchema(base, schemaRel)
	if err != nil {
		return err
	}
	var value any
	if err := json.Unmarshal(data, &value); err != nil {
		return fmt.Errorf("解析 %s 失败：%w", label, err)
	}
	if err := validateSchemaNode(schema, schema, value, label, "$"); err != nil {
		return err
	}
	return nil
}

func loadSchema(base, schemaRel string) (any, error) {
	schemaData, err := os.ReadFile(filepath.Join(base, filepath.FromSlash(schemaRel)))
	if err != nil {
		return nil, fmt.Errorf("读取契约 %s 失败：%w", schemaRel, err)
	}
	var schema any
	if err := json.Unmarshal(schemaData, &schema); err != nil {
		return nil, fmt.Errorf("解析契约 %s 失败：%w", schemaRel, err)
	}
	if err := validateSchemaDefinition(schema, schema, "$"); err != nil {
		return nil, fmt.Errorf("契约 %s 结构非法：%w", schemaRel, err)
	}
	return schema, nil
}

func validateSchemaDefinition(root, schema any, path string) error {
	node, ok := schema.(map[string]any)
	if !ok {
		return fmt.Errorf("%s: schema 节点不是对象", path)
	}
	for key, value := range node {
		if !schemaKeywords[key] {
			return fmt.Errorf("%s: 不支持的 schema 关键字 %q", path, key)
		}
		switch key {
		case "$schema", "$id", "description", "title":
			if _, ok := value.(string); !ok {
				return fmt.Errorf("%s.%s: 应为字符串", path, key)
			}
		case "$ref":
			ref, ok := value.(string)
			if !ok {
				return fmt.Errorf("%s.$ref: 应为字符串", path)
			}
			resolved, err := resolveSchemaRef(root, ref)
			if err != nil {
				return fmt.Errorf("%s.$ref: %w", path, err)
			}
			if _, ok := resolved.(map[string]any); !ok {
				return fmt.Errorf("%s.$ref: 目标不是 schema 对象", path)
			}
			for sibling := range node {
				if sibling != "$ref" && sibling != "description" && sibling != "title" {
					return fmt.Errorf("%s.$ref: 不支持同级约束 %q", path, sibling)
				}
			}
		case "$defs":
			defs, ok := value.(map[string]any)
			if !ok {
				return fmt.Errorf("%s.$defs: 应为对象", path)
			}
			for name, def := range defs {
				if err := validateSchemaDefinition(root, def, path+".$defs."+name); err != nil {
					return err
				}
			}
		case "type":
			if err := validateSchemaType(value, path+".type"); err != nil {
				return err
			}
		case "const":
			// 任意 JSON 值。
		case "enum":
			values, ok := value.([]any)
			if !ok || len(values) == 0 {
				return fmt.Errorf("%s.enum: 应为非空数组", path)
			}
		case "properties":
			props, ok := value.(map[string]any)
			if !ok {
				return fmt.Errorf("%s.properties: 应为对象", path)
			}
			for name, prop := range props {
				if err := validateSchemaDefinition(root, prop, path+".properties."+name); err != nil {
					return err
				}
			}
		case "required":
			required, ok := value.([]any)
			if !ok {
				return fmt.Errorf("%s.required: 应为字符串数组", path)
			}
			for _, item := range required {
				if _, ok := item.(string); !ok {
					return fmt.Errorf("%s.required: 应为字符串数组", path)
				}
			}
		case "additionalProperties":
			switch v := value.(type) {
			case bool:
			case map[string]any:
				if err := validateSchemaDefinition(root, v, path+".additionalProperties"); err != nil {
					return err
				}
			default:
				return fmt.Errorf("%s.additionalProperties: 应为布尔值或 schema 对象", path)
			}
		case "items":
			if _, ok := value.(map[string]any); !ok {
				return fmt.Errorf("%s.items: 仅支持单个 schema 对象", path)
			}
			if err := validateSchemaDefinition(root, value, path+".items"); err != nil {
				return err
			}
		case "minItems", "minLength", "minProperties":
			num, ok := value.(float64)
			if !ok || num < 0 || math.Trunc(num) != num {
				return fmt.Errorf("%s.%s: 应为非负整数", path, key)
			}
		case "uniqueItems":
			if _, ok := value.(bool); !ok {
				return fmt.Errorf("%s.uniqueItems: 应为布尔值", path)
			}
		case "minimum":
			if _, ok := value.(float64); !ok {
				return fmt.Errorf("%s.minimum: 应为数字", path)
			}
		case "pattern":
			pattern, ok := value.(string)
			if !ok {
				return fmt.Errorf("%s.pattern: 应为字符串", path)
			}
			if _, err := regexp.Compile(pattern); err != nil {
				return fmt.Errorf("%s.pattern: 非法正则：%w", path, err)
			}
		}
	}
	return nil
}

func validateSchemaType(raw any, path string) error {
	switch t := raw.(type) {
	case string:
		if !schemaTypes[t] {
			return fmt.Errorf("%s: 未知类型 %q", path, t)
		}
	case []any:
		if len(t) == 0 {
			return fmt.Errorf("%s: 类型数组不能为空", path)
		}
		for _, item := range t {
			name, ok := item.(string)
			if !ok || !schemaTypes[name] {
				return fmt.Errorf("%s: 类型数组包含非法值 %v", path, item)
			}
		}
	default:
		return fmt.Errorf("%s: 应为字符串或字符串数组", path)
	}
	return nil
}

func validateSchemaNode(root, schema, value any, label, path string) error {
	node, ok := schema.(map[string]any)
	if !ok {
		return fmt.Errorf("%s%s: schema 节点不是对象", label, path)
	}
	if ref, ok := node["$ref"].(string); ok {
		resolved, err := resolveSchemaRef(root, ref)
		if err != nil {
			return fmt.Errorf("%s%s: %w", label, path, err)
		}
		return validateSchemaNode(root, resolved, value, label, path)
	}
	if rawType, ok := node["type"]; ok {
		okType, err := matchesType(rawType, value)
		if err != nil {
			return fmt.Errorf("%s%s: %w", label, path, err)
		}
		if !okType {
			return fmt.Errorf("%s%s: 类型应为 %v", label, path, rawType)
		}
	}
	if want, ok := node["const"]; ok && !reflect.DeepEqual(want, value) {
		return fmt.Errorf("%s%s: 应等于 %v", label, path, want)
	}
	if rawEnum, ok := node["enum"].([]any); ok {
		found := false
		for _, item := range rawEnum {
			if reflect.DeepEqual(item, value) {
				found = true
				break
			}
		}
		if !found {
			return fmt.Errorf("%s%s: 不在枚举范围内", label, path)
		}
	}
	if num, ok := value.(float64); ok {
		if min, ok := node["minimum"].(float64); ok && num < min {
			return fmt.Errorf("%s%s: 小于最小值 %v", label, path, min)
		}
	}
	if str, ok := value.(string); ok {
		if min, ok := node["minLength"].(float64); ok && utf8.RuneCountInString(str) < int(min) {
			return fmt.Errorf("%s%s: 长度小于 %d", label, path, int(min))
		}
		if pattern, ok := node["pattern"].(string); ok {
			re, err := regexp.Compile(pattern)
			if err != nil {
				return fmt.Errorf("%s%s: schema pattern 非法：%w", label, path, err)
			}
			if !re.MatchString(str) {
				return fmt.Errorf("%s%s: 不匹配 pattern %s", label, path, pattern)
			}
		}
	}
	if arr, ok := value.([]any); ok {
		if min, ok := node["minItems"].(float64); ok && len(arr) < int(min) {
			return fmt.Errorf("%s%s: 数组少于 %d 项", label, path, int(min))
		}
		if unique, ok := node["uniqueItems"].(bool); ok && unique {
			for i := 0; i < len(arr); i++ {
				for j := i + 1; j < len(arr); j++ {
					if reflect.DeepEqual(arr[i], arr[j]) {
						return fmt.Errorf("%s%s: 数组项重复", label, path)
					}
				}
			}
		}
		if itemSchema, ok := node["items"]; ok {
			for i, item := range arr {
				if err := validateSchemaNode(root, itemSchema, item, label, fmt.Sprintf("%s[%d]", path, i)); err != nil {
					return err
				}
			}
		}
	}
	if obj, ok := value.(map[string]any); ok {
		if min, ok := node["minProperties"].(float64); ok && len(obj) < int(min) {
			return fmt.Errorf("%s%s: 对象属性少于 %d", label, path, int(min))
		}
		props, _ := node["properties"].(map[string]any)
		if required, ok := node["required"].([]any); ok {
			for _, item := range required {
				key, _ := item.(string)
				if _, exists := obj[key]; !exists {
					return fmt.Errorf("%s%s: 缺少必填字段 %s", label, path, key)
				}
			}
		}
		for key, value := range obj {
			keyPath := path + "." + key
			if propSchema, exists := props[key]; exists {
				if err := validateSchemaNode(root, propSchema, value, label, keyPath); err != nil {
					return err
				}
				continue
			}
			switch extra := node["additionalProperties"].(type) {
			case bool:
				if !extra {
					return fmt.Errorf("%s%s: 不允许额外字段", label, keyPath)
				}
			case map[string]any:
				if err := validateSchemaNode(root, extra, value, label, keyPath); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func matchesType(raw any, value any) (bool, error) {
	switch t := raw.(type) {
	case string:
		return matchesSingleType(t, value), nil
	case []any:
		for _, item := range t {
			name, ok := item.(string)
			if !ok {
				return false, fmt.Errorf("schema type 数组包含非字符串")
			}
			if matchesSingleType(name, value) {
				return true, nil
			}
		}
		return false, nil
	default:
		return false, fmt.Errorf("schema type 非法：%v", raw)
	}
}

func matchesSingleType(name string, value any) bool {
	switch name {
	case "object":
		_, ok := value.(map[string]any)
		return ok
	case "array":
		_, ok := value.([]any)
		return ok
	case "string":
		_, ok := value.(string)
		return ok
	case "integer":
		num, ok := value.(float64)
		return ok && math.Trunc(num) == num
	case "number":
		_, ok := value.(float64)
		return ok
	case "boolean":
		_, ok := value.(bool)
		return ok
	case "null":
		return value == nil
	default:
		return false
	}
}

func resolveSchemaRef(root any, ref string) (any, error) {
	if !strings.HasPrefix(ref, "#/") {
		return nil, fmt.Errorf("不支持的 $ref：%s", ref)
	}
	current := root
	for _, rawPart := range strings.Split(strings.TrimPrefix(ref, "#/"), "/") {
		part := strings.ReplaceAll(strings.ReplaceAll(rawPart, "~1", "/"), "~0", "~")
		switch node := current.(type) {
		case map[string]any:
			next, ok := node[part]
			if !ok {
				return nil, fmt.Errorf("$ref 路径不存在：%s", ref)
			}
			current = next
		case []any:
			var idx int
			if _, err := fmt.Sscanf(part, "%d", &idx); err != nil || idx < 0 || idx >= len(node) {
				return nil, fmt.Errorf("$ref 路径不存在：%s", ref)
			}
			current = node[idx]
		default:
			return nil, fmt.Errorf("$ref 路径不存在：%s", ref)
		}
	}
	return current, nil
}
