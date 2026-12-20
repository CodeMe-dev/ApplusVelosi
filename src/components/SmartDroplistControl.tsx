import { useEffect, useMemo, useState } from 'react';
import { capitalizeUserText, capitalizeUserTextOnCommit } from '../utils/textFormat';

const NEW_OPTION_SENTINEL = '__SMART_NEW_OPTION__';

interface SmartDroplistControlProps {
  id?: string;
  value: string;
  options: string[];
  placeholder?: string;
  customPlaceholder?: string;
  disabled?: boolean;
  required?: boolean;
  /**
   * When true (default), renders a droplist whenever there are 2+ distinct options
   * (or when allowSingleDropdown is true and there is 1+ option).
   */
  allowSingleDropdown?: boolean;
  /** When false, disables "+ Enter new option..." and keeps selection strictly within options (default true). */
  allowCustom?: boolean;
  /** Capitalize user-typed text (default true). Disable for codes/IDs if needed. */
  capitalize?: boolean;
  className?: string;
  inputClassName?: string;
  onChange: (nextVal: string) => void;
}

export function SmartDroplistControl({
  id,
  value,
  options,
  placeholder = 'Select...',
  customPlaceholder,
  disabled = false,
  required = false,
  allowSingleDropdown = true,
  allowCustom = true,
  capitalize = true,
  className = '',
  inputClassName = '',
  onChange,
}: SmartDroplistControlProps) {
  const extraClasses = [className, inputClassName].filter(Boolean).join(' ');
  const minOptions = allowSingleDropdown ? 1 : 2;
  const hasDropdown = options.length >= minOptions;

  const [customMode, setCustomMode] = useState(false);

  // Deduplicate options case-insensitively while preserving order
  const uniqueOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const opt of options) {
      const trimmed = opt.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) seen.set(key, trimmed);
    }
    return Array.from(seen.values());
  }, [options]);

  // Reset customMode if parent switches record and options exist
  useEffect(() => {
    if (!hasDropdown) {
      setCustomMode(false);
    }
  }, [hasDropdown]);

  const trimmedVal = (value || '').trim();
  const matchedOption = useMemo(() => {
    if (!trimmedVal) return '';
    const lower = trimmedVal.toLowerCase();
    return uniqueOptions.find((opt) => opt.toLowerCase() === lower) ?? '';
  }, [trimmedVal, uniqueOptions]);

  const selectValue = matchedOption || value;

  if (!hasDropdown || (allowCustom && customMode)) {
    return (
      <div className="flex items-center gap-1.5">
        <input
          id={id}
          type="text"
          disabled={disabled}
          required={required}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={(e) => {
            if (!capitalize) return;
            const formatted = capitalizeUserTextOnCommit(e.target.value);
            if (formatted !== e.target.value) {
              onChange(formatted);
            }
          }}
          placeholder={customPlaceholder || placeholder}
          autoFocus={customMode}
          className={`flex-1 min-w-0 px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6] ${
            capitalize ? 'capitalize' : ''
          } ${extraClasses}`}
        />
        {hasDropdown && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (capitalize && value.trim()) {
                onChange(capitalizeUserTextOnCommit(value));
              }
              setCustomMode(false);
            }}
            title="Switch back to droplist"
            className="px-2.5 py-2 text-[11px] font-semibold text-[#2C2C31] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            List
          </button>
        )}
      </div>
    );
  }

  return (
    <select
      id={id}
      disabled={disabled}
      required={required}
      value={selectValue}
      onChange={(e) => {
        if (e.target.value === NEW_OPTION_SENTINEL) {
          setCustomMode(true);
        } else {
          const picked = capitalize ? capitalizeUserText(e.target.value) : e.target.value;
          onChange(picked);
        }
      }}
      className={`w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6] ${extraClasses}`}
    >
      <option value="">{placeholder}</option>
      {trimmedVal !== '' && !matchedOption && (
        <option value={value}>{capitalize ? capitalizeUserText(value) : value}</option>
      )}
      {uniqueOptions.map((opt) => (
        <option key={opt} value={opt}>
          {opt}
        </option>
      ))}
      {allowCustom && <option value={NEW_OPTION_SENTINEL}>+ Enter new option...</option>}
    </select>
  );
}
