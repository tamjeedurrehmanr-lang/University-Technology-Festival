export default function Field({
  label,
  type = 'text',
  value,
  onChange,
  required,
  autoComplete,
  min,
  max,
  minLength,
  maxLength,
  hint,
  disabled
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type={type}
        value={value ?? ''}
        required={required}
        autoComplete={autoComplete}
        min={min}
        max={max}
        minLength={minLength}
        maxLength={maxLength}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint && <small>{hint}</small>}
    </label>
  );
}
