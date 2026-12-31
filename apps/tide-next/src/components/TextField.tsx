import { useId } from 'react';
import { Input, type InputProps } from './ui/input';

export { Input } from './ui/input';

export interface TextFieldProps extends InputProps {
  label: string;
  hint?: string;
  error?: string;
}

function mergeIds(...values: (string | undefined)[]): string | undefined {
  const tokens = values
    .filter((value): value is string => Boolean(value))
    .flatMap((value) => value.trim().split(/\s+/))
    .filter(Boolean);
  const unique = [...new Set(tokens)];
  return unique.length > 0 ? unique.join(' ') : undefined;
}

export function TextField({
  label,
  hint,
  error,
  className,
  id,
  'aria-describedby': describedBy,
  'aria-invalid': ariaInvalid,
  ...rest
}: TextFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const mergedDescribedBy = mergeIds(
    describedBy,
    hint ? hintId : undefined,
    error ? errorId : undefined,
  );

  return (
    <div className={['flex flex-col gap-1 text-sm', className].filter(Boolean).join(' ')}>
      <label htmlFor={inputId} className="font-semibold text-tn-muted">
        {label}
      </label>
      <Input
        id={inputId}
        aria-invalid={error ? true : ariaInvalid}
        aria-describedby={mergedDescribedBy}
        {...rest}
      />
      {hint ? (
        <span id={hintId} className="text-xs text-tn-muted">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={errorId} className="text-xs text-danger" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
