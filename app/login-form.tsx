"use client";
import {useState} from "react";
import {ArrowRight} from "lucide-react";
import {Button} from "@/components/ui/button";
import {PasswordInput} from "@/components/password-input";
import {LegalLinks} from "@/components/legal-links";
import {BRAND_NAME} from "@/lib/brand";
import {tickLearnOrigin} from "@/lib/ticklearn-routes";
import {t,type Language} from "@/lib/i18n";
import {PasswordRecoveryButton} from "./password-recovery";
import type {StudentContactInput} from '@/lib/student-contact';

export function AuthBrandLogo({ small = false }: { small?: boolean }) { return <span className={`brand-logo ${small ? "small" : ""}`}><img src="/tickminder-logo.svg" width={small ? 40 : 80} height={small ? 40 : 80} alt={BRAND_NAME} /></span>; }
export function AuthLanguageSwitcher({ language, change }: { language: Language; change: (next: Language) => void }) { return <div className="language-switch" role="group" aria-label={t("语言")}><button type="button" aria-pressed={language === "zh"} onClick={() => change("zh")}>中文</button><span className="language-separator" aria-hidden="true">|</span><button type="button" aria-pressed={language === "en"} onClick={() => change("en")}>EN</button></div>; }
function SignupPhoneForm({language,registration,busy}:{language:Language;registration:{submit:(contact:StudentContactInput)=>Promise<void>;cancel:()=>void};busy:boolean}){
    const zh=language==='zh';
    return <form data-testid="signup-phone" onSubmit={event=>{
        event.preventDefault();
        const values=new FormData(event.currentTarget);
        void registration.submit({phone:String(values.get('phone')??''),kind:values.get('phoneKind')==='parent'?'parent':'student'});
    }}>
        <label>{zh?'手机号码（必填）':'Mobile number (required)'}
            <input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0123456789" maxLength={40} autoFocus required disabled={busy}/>
        </label>
        <label>{zh?'号码属于':'Whose number is this?'}
            <select name="phoneKind" disabled={busy}>
                <option value="student">{zh?'本人':'Me'}</option>
                <option value="parent">{zh?'家长或监护人':'Parent or guardian'}</option>
            </select>
        </label>
        <Button className="primary-full" disabled={busy}>{zh?'完成注册':'Complete registration'}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={registration.cancel}>{zh?'返回登录':'Back to sign in'}</Button>
    </form>;
}

export function LoginForm({ googleButton, clientId, login, busy, message, language, changeLanguage,invitedGroup,registration }: {
    invitedGroup?:string;
    registration?: {submit:(contact:StudentContactInput)=>Promise<void>;cancel:()=>void};
    googleButton: React.RefObject<HTMLDivElement | null>;
    clientId: string | null;
    login: (username: string, password: string) => Promise<void>;
    busy: boolean;
    message: string;
    language: Language;
    changeLanguage: (next: Language) => void;
}) {
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    return <main className="auth-shell auth-login-shell"><div className="auth-layout"><section className="auth-story"><div className="auth-story-brand"><AuthBrandLogo/><strong>{BRAND_NAME}</strong></div><img className="auth-story-illustration" src="/mascots/reading.png" width={512} height={512} alt="" loading="lazy" decoding="async"/><h2>{t("学习与协作")}</h2><p>{t("集中管理课程日程、功课与教学资料。")}</p></section><div className="auth-card"><div className="auth-login-heading"><div className="auth-mobile-brand"><AuthBrandLogo small/><strong>{BRAND_NAME}</strong></div><AuthLanguageSwitcher language={language} change={changeLanguage}/></div><p className="eyebrow">{language === "zh" ? `欢迎使用 ${BRAND_NAME}` : `Welcome to ${BRAND_NAME}`}</p><h1>{registration?(language==='zh'?'完成注册':'Complete registration'):t('登录')}</h1>{invitedGroup&&<p className="notice">{t("注册加入")} · {invitedGroup}</p>}{registration&&<SignupPhoneForm language={language} registration={registration} busy={busy}/>}
    <div hidden={Boolean(registration)}><p>{t("使用密码或 Google 账号登录")}</p>
    <form onSubmit={e => { e.preventDefault(); login(username, password); }}><label>{t("邮箱或用户名")}<input name="username" required autoComplete="username" autoCapitalize="none" maxLength={254} value={username} onChange={e => setUsername(e.target.value)}/></label><label>{t("\u5BC6\u7801")}<PasswordInput name="password" required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)}/></label><Button className="primary-full" disabled={busy}>{t("登录")}</Button></form>
    <p className="auth-divider">{t("\u6216\u4F7F\u7528 Google \u767B\u5F55")}</p>{clientId ? <div ref={googleButton} className="google-signin"/> : <div className="notice">{t("Google \u767B\u5F55\u5C1A\u672A\u914D\u7F6E\uFF1B\u53EF\u4EE5\u4F7F\u7528\u7BA1\u7406\u5458\u521B\u5EFA\u7684\u8D26\u53F7\u5BC6\u7801\u3002")}</div>}<PasswordRecoveryButton language={language} initialIdentifier={username} disabled={busy}/>
    <div className="auth-ticklearn">
      <Button asChild variant="outline" size="lg">
        <a href={tickLearnOrigin+'/?lang='+language}>
          {language==='zh'?'前往 TickLearn':'Go to TickLearn'}
          <ArrowRight aria-hidden="true"/>
        </a>
      </Button>
      <p>{language==='zh'?'校外访客也可免费注册学习。':'Anyone can sign up for a free learning account.'}</p>
    </div></div>{busy && <small>{t("\u6B63\u5728\u9A8C\u8BC1\u8D26\u53F7\u2026")}</small>}{message && <div className="error" role="alert">{message}</div>}<p className="auth-legal-note">{t("登录前，请阅读服务条款与隐私政策。")}</p><LegalLinks language={language} className="auth-legal"/></div></div></main>;
}
