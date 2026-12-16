import React from "react";
import { BrandMark } from "../components/ui.jsx";
import "./login-design.css";

function Glyph({type}) {
    const paths = {
        arrow: "M4 12h15m-6-6 6 6-6 6",
        info: "M12 8v5m0 3h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z",
    };
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[type]}/></svg>;
}

function Action({children,variant="primary",href,...props}) {
    const cls="access-action access-action--"+variant;
    if(href) return <a className={cls} href={href} target="_blank" rel="noopener noreferrer">{children}<Glyph type="arrow"/></a>;
    return <button className={cls} type="button" {...props}>{children}</button>;
}

function AccessField({label,...props}) {
    return <label className="access-field"><span>{label}</span><input {...props}/></label>;
}

export function LoginPage({
    err, authEnabled,authBusy,loginUsername,loginPassword,setLoginUsername,setLoginPassword,onSubmit,
    setupMode,maxEnroll,maxPending,maxCode,setMaxCode,rememberMax,setRememberMax,onRestart,
    maxWait,noMaxCode,maxDeliveryError,onResend,
}) {
    const heading=setupMode?"Создайте пароль":maxEnroll?"Подключите MAX":maxPending?"Подтверждение входа":"Вход в BotInfo";
    const codeValid=/^(?:[0-9]{6}|[A-Z0-9]{4}-[A-Z0-9]{4})$/i.test(maxCode?.trim()||"");
    const codeAllowed=codeValid&&!(noMaxCode&&/^[0-9]{6}$/.test(maxCode?.trim()||""));
    const canSubmit=Boolean(!authBusy&&(setupMode?loginPassword:maxPending?codeAllowed:loginUsername?.trim()&&loginPassword));
    const submit=e=>{e.preventDefault();if(canSubmit)onSubmit();};
    const wait = maxWait>0 ? `${Math.floor(maxWait/60)}:${String(maxWait%60).padStart(2,"0")}` : "";
    return (
        <main className="access-page">
          <div className="access-frame">
            <div className="access-rail" aria-hidden="true">
              <svg className="access-art" viewBox="0 0 430 280" fill="none" aria-hidden="true">
                <path d="M-50 214H98c45 0 48-40 99-40h40c58 0 57 42 111 42h114M-40 124H83c47 0 54 46 107 46h24c45 0 61-61 108-61h140M-28 48h170c37 0 47 43 102 43h213M-30 262h172c57 0 77-41 129-41h192" stroke="#35518a" strokeWidth="1.3"/>
                <rect x="72" y="106" width="146" height="101" rx="22" transform="rotate(-11 72 106)" fill="#244582" stroke="#5174bb" strokeWidth="1.3"/>
                <path d="M123 143h53m-53 19h36" stroke="#89a8de" strokeWidth="4" strokeLinecap="round"/>
                <path d="M163 75h143c17 0 30 14 30 30v67c0 17-13 30-30 30h-83l-30 18v-18h-30c-17 0-30-13-30-30v-67c0-16 13-30 30-30Z" fill="#cbdcff" stroke="#e0eaff" strokeWidth="1.5"/>
                <circle cx="235" cy="135" r="37" fill="#225bd4"/>
                <path d="m235 111-17 6.5v13c0 12 6.7 19.5 17 24 10.3-4.5 17-12 17-24v-13l-17-6.5Zm-7.5 21.5 5.2 5.2 10.8-11.2" stroke="#f8fbff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="359" cy="109" r="4" fill="#adc6ff"/><circle cx="49" cy="214" r="4" fill="#adc6ff"/>
              </svg>
            </div>

            <section className="access-panel" aria-labelledby="access-heading">
              <header className="access-heading"><BrandMark size="lg"/><h1 id="access-heading">{heading}</h1></header>
              {err&&<div className="access-notice access-notice--error" role="alert"><Glyph type="info"/><span>{err}</span></div>}
              {!authEnabled?<div className="access-notice"><Glyph type="info"/><span>Авторизация недоступна. Обратитесь к администратору.</span></div>:
              maxEnroll?(
                <div className="access-form">
                  <p className="access-help">Нажмите «Запустить» в боте MAX, затем вернитесь сюда.</p>
                  <Action href={maxEnroll}>Открыть в MAX</Action>
                  <Action variant="secondary" onClick={onSubmit} disabled={authBusy}>Получить код</Action>
                  <div className="access-secondary"><Action variant="text" onClick={onRestart} disabled={authBusy}>Начать заново</Action></div>
                </div>
              ):(
                <form className="access-form" onSubmit={submit}>
                  {setupMode?<>
                    <AccessField label="Новый пароль" type="password" autoComplete="new-password" minLength={16} required autoFocus
                      value={loginPassword} onChange={e=>setLoginPassword(e.target.value)} disabled={authBusy}/>
                    <p className="access-help">От 16 символов: заглавная и строчная буквы, цифра и спецсимвол.</p>
                  </>:maxPending?<>
                    {maxDeliveryError?<div className="access-notice access-notice--error" role="alert"><Glyph type="info"/><span>Не удалось отправить код.</span></div>:
                      !noMaxCode?<p className="access-help">Код отправлен в MAX. Действует 5 минут.</p>:null}
                    <AccessField label="Код из MAX или резервный код" className="access-code" name="max-code" autoComplete="one-time-code" maxLength={9}
                      autoCapitalize="characters" spellCheck={false} autoFocus value={maxCode} onChange={e=>setMaxCode(e.target.value)} disabled={authBusy}/>
                    <label className="access-remember"><input type="checkbox" checked={rememberMax} onChange={e=>setRememberMax(e.target.checked)} disabled={authBusy}/>
                      <span>Запомнить этот браузер на 30 дней</span></label>
                  </>:<>
                    <AccessField label="Логин" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus value={loginUsername} onChange={e=>setLoginUsername(e.target.value)} disabled={authBusy}/>
                    <AccessField label="Пароль" name="password" type="password" autoComplete="current-password" value={loginPassword} onChange={e=>setLoginPassword(e.target.value)} disabled={authBusy}/>
                  </>}
                  <Action type="submit" disabled={!canSubmit}>{authBusy?"Проверяем…":setupMode?"Установить пароль":maxPending?"Подтвердить вход":"Войти"}</Action>
                  {maxPending?<div className="access-secondary">
                      <Action variant="text" onClick={onResend} disabled={authBusy || maxWait>0}>{wait?`Новый код через ${wait}`:"Запросить код"}</Action>
                      <Action variant="text" onClick={onRestart} disabled={authBusy}>Начать заново</Action>
                    </div>:null}
                </form>
              )}
            </section>
          </div>
        </main>
    );
}
