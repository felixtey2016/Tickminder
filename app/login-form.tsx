"use client";
import {useFieldFeedback} from "@/components/field-feedback";
import {useState} from "react";
import {ArrowRight} from "lucide-react";
import {Button} from "@/components/ui/button";
import {PasswordInput} from "@/components/password-input";
import {LegalLinks} from "@/components/legal-links";
import {BRAND_NAME} from "@/lib/brand";
import {tickLearnStudyOrigin} from "@/lib/ticklearn-routes";
import {t,type Language} from "@/lib/i18n";
import {PasswordRecoveryButton} from "./password-recovery";
import type {StudentContactInput} from '@/lib/student-contact';

export function TickMinderMark({size, alt = "", className}: {size:number; alt?:string; className?:string}) {
    return <picture className={className}>
        <source type="image/svg+xml" srcSet="/tickminder-logo.svg"/>
        <img src="/tickminder-logo-192.png" width={size} height={size} alt={alt}/>
    </picture>;
}

export function AuthBrandLogo({ small = false }: { small?: boolean }) {
    return <TickMinderMark size={small ? 40 : 80} alt={BRAND_NAME} className={small ? "brand-logo small" : "brand-logo"}/>;
}
export function AuthLanguageSwitcher({ language, change }: { language: Language; change: (next: Language) => void }) { return <div className="language-switch" role="group" aria-label={t("语言")}><button type="button" aria-pressed={language === "zh"} onClick={() => change("zh")}>中文</button><span className="language-separator" aria-hidden="true">|</span><button type="button" aria-pressed={language === "en"} onClick={() => change("en")}>EN</button></div>; }
function SignupPhoneForm({language,registration,busy}:{language:Language;registration:{submit:(contact:StudentContactInput)=>Promise<void>;cancel:()=>void};busy:boolean}){
    const feedback=useFieldFeedback(language);
    const zh=language==='zh';
    return <form {...feedback.form} data-testid="signup-phone" onSubmit={event=>{
        event.preventDefault();
        const values=new FormData(event.currentTarget);
        void registration.submit({phone:String(values.get('phone')??''),kind:values.get('phoneKind')==='parent'?'parent':'student'});
    }}>
        <label>{zh?'手机号码（必填）':'Mobile number (required)'}
            <input {...feedback.field("phone")} name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0123456789" maxLength={40} autoFocus required disabled={busy}/>{feedback.message("phone")}
        </label>
        <label>{zh?'号码属于':'Whose number is this?'}
            <select name="phoneKind" disabled={busy}>
                <option value="student">{zh?'本人':'Me'}</option>
                <option value="parent">{zh?'家长或监护人':'Parent or guardian'}</option>
            </select>
        </label>
        <Button className="primary-full" loading={busy} disabled={busy}>{zh?'完成注册':'Complete registration'}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={registration.cancel}>{zh?'返回登录':'Back to sign in'}</Button>
    </form>;
}

export function LoginForm({ googleButton, clientId, login, busy, message, language, changeLanguage,invitedGroup,registration,learningSession }: {
    learningSession?: boolean;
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
    const feedback = useFieldFeedback(language, true);
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    return <main className="auth-shell auth-login-shell"><div className="auth-layout"><section className="auth-story"><div className="auth-story-brand"><AuthBrandLogo/><strong>{BRAND_NAME}</strong></div>
        <picture className="auth-story-illustration">
          <source type="image/webp" srcSet="/mascots/reading-260.webp 260w, /mascots/reading-512.webp 512w" sizes="260px"/>
          <img src="/mascots/reading.png" width={512} height={512} alt="" loading="lazy" decoding="async"/>
        </picture>
        <h2>{t("学习与协作")}</h2><p>{t("集中管理课程日程、功课与教学资料。")}</p></section><div className="auth-card"><div className="auth-login-heading"><div className="auth-mobile-brand"><AuthBrandLogo small/><strong>{BRAND_NAME}</strong></div><AuthLanguageSwitcher language={language} change={changeLanguage}/></div><p className="eyebrow">{language === "zh" ? `欢迎使用 ${BRAND_NAME}` : `Welcome to ${BRAND_NAME}`}</p><h1>{registration?(language==='zh'?'完成注册':'Complete registration'):(language==='zh'?'选择入口':'Choose where to go')}</h1>{invitedGroup&&<p className="notice">{t("注册加入")} · {invitedGroup}</p>}{registration&&<SignupPhoneForm language={language} registration={registration} busy={busy}/>}
    {!registration&&<nav aria-label={language==='zh'?'选择入口':'Choose a destination'} className="auth-paths">
        <a className="auth-ticklearn" href={learningSession?'/api/ticklearn/entry?lang='+language:tickLearnStudyOrigin+'/ticklearn/login?lang='+language}>
          <picture>
            <source type="image/webp" srcSet="/branding/ticklearn-logo.webp"/>
            <img src="/branding/ticklearn-logo.png" width="40" height="40" alt=""/>
          </picture>
          <span><strong>{learningSession?(language==='zh'?'进入我的学习':'Go to my learning'):(language==='zh'?'去 TickLearn 学习':'Study with TickLearn')}</strong>
          <small>{language==='zh'?'做练习、看视频、玩游戏':'Quizzes, videos and games'}</small></span>
          <ArrowRight aria-hidden="true"/>
        </a>
        <a href="#centre-login" aria-current="page" className="auth-centre">
          <AuthBrandLogo small/>
          <span><strong>{language==='zh'?'登录 TickMinder':'Sign in to TickMinder'}</strong>
          <small>{language==='zh'?'课表、考勤、学费与教务':'Timetable, attendance and fees'}</small></span>
        </a>
    </nav>}
    <div hidden={Boolean(registration)}>
    <form {...feedback.form} aria-busy={busy} onSubmit={e => { e.preventDefault(); if (!busy) login(username, password); }}><label>{t("邮箱或用户名")}<input id="centre-login" {...feedback.field("username")} name="username" required autoComplete="username" autoCapitalize="none" maxLength={254} value={username} onChange={e => setUsername(e.target.value)}/>{feedback.message("username")}</label><label>{t("\u5BC6\u7801")}<PasswordInput {...feedback.field("password")} name="password" required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)}/>{feedback.message("password")}</label>{message&&<div className="auth-submit-error" role="alert" data-error-popup-ignore>{message}</div>}<Button className="primary-full" loading={busy} disabled={busy}>{language==='zh'?'登录 TickMinder':'Sign in to TickMinder'}</Button></form>
    <p className="auth-divider">{t("\u6216\u4F7F\u7528 Google \u767B\u5F55")}</p>{clientId ? <div className="auth-google-slot">
      <div ref={googleButton} className="google-signin"/>
      <p className="auth-google-help">{language==='zh'?'如果 Google 登录按钮没有出现，请检查网络后刷新。':'If the Google button does not appear, check your connection and reload.'}</p>
    </div> : <div className="notice">{t("Google \u767B\u5F55\u5C1A\u672A\u914D\u7F6E\uFF1B\u53EF\u4EE5\u4F7F\u7528\u7BA1\u7406\u5458\u521B\u5EFA\u7684\u8D26\u53F7\u5BC6\u7801\u3002")}</div>}<PasswordRecoveryButton language={language} initialIdentifier={username} disabled={busy}/>
    </div>{busy && <small role="status">{t("\u6B63\u5728\u9A8C\u8BC1\u8D26\u53F7\u2026")}</small>}{registration && message && <div className="error" role="alert">{message}</div>}<p className="auth-legal-note">{t("登录前，请阅读服务条款与隐私政策。")}</p><LegalLinks language={language} className="auth-legal"/></div></div></main>;
}
