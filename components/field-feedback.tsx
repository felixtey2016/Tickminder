"use client";

import { useId, useRef, useState, type FormEvent } from "react";

type Locale = "zh" | "en" | "ms";
type Name = "name" | "phone" | "username" | "password";
const instructions = {
  name: ["请填写姓名。", "Enter your name.", "Masukkan nama anda."],
  phone: ["请填写手机号码。", "Enter your mobile number.", "Masukkan nombor telefon bimbit anda."],
  username: ["请填写用户名。", "Enter a username.", "Masukkan nama pengguna."],
  login: ["请填写用户名或邮箱。", "Enter your username or email.", "Masukkan nama pengguna atau e-mel."],
  password: ["请填写密码。", "Enter your password.", "Masukkan kata laluan."],
  format: ["请使用字母或数字开头，填写 3 至 40 个有效字符。", "Use 3–40 characters, starting with a letter or number.", "Gunakan 3–40 aksara, bermula dengan huruf atau nombor."],
  length: ["密码至少需要 8 个字符。", "Use at least 8 characters.", "Gunakan sekurang-kurangnya 8 aksara."],
  invalid: ["请检查此项。", "Check this field.", "Semak medan ini."],
};

// Only keep error codes. The browser still owns validity, autocomplete and submission.
export function useFieldFeedback(language: Locale, login = false) {
  const prefix = useId();
  const moving = useRef(false);
  const [errors, setErrors] = useState<Partial<Record<Name, keyof typeof instructions>>>({});
  const index = language === "zh" ? 0 : language === "ms" ? 2 : 1;
  function report(event: FormEvent<HTMLFormElement>) {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || !["name", "phone", "username", "password"].includes(field.name)) return;
    const name = field.name as Name;
    const v = field.validity;
    const code = v.valueMissing ? (login && name === "username" ? "login" : name)
      : v.patternMismatch && name === "username" ? "format"
      : v.tooShort && name === "password" ? "length" : "invalid";
    const invalid = event.type === "invalid";
    if (invalid) {
      event.preventDefault();
      if (!moving.current) {
        moving.current = true;
        requestAnimationFrame(() => {
          moving.current = false;
          if (!field.isConnected || field.validity.valid) return;
          field.focus({preventScroll:true});
          field.scrollIntoView({block:"center", behavior:"instant"});
        });
      }
    }
    setErrors(previous => {
      if (!invalid && !previous[name]) return previous;
      const next = v.valid ? undefined : code;
      return previous[name] === next ? previous : {...previous, [name]:next};
    });
  }
  const id = (name:Name) => prefix + "-" + name + "-feedback";
  function field(name:Name, hint?:string) {
    return {
      "aria-invalid": errors[name] ? true as const : undefined,
      "aria-describedby": [hint, errors[name] && id(name)].filter(Boolean).join(" ") || undefined,
    };
  }
  function message(name:Name) {
    const code = errors[name];
    return code ? <span id={id(name)} className="auth-field-error">{instructions[code][index]}</span> : null;
  }
  return {field, message, reset:()=>setErrors({}), form: {"data-field-feedback":"inline", onInvalid:report, onInput:report}};
}
