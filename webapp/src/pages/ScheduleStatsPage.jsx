import React, { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";
import "./schedule-stats.css";
const fmt = new Intl.NumberFormat("ru-RU");
const n = v => v == null ? "—" : fmt.format(v);
const short = iso => iso ? iso.slice(8,10) + "." + iso.slice(5,7) : "";
const captions = { requests:"Запросы расписания", active:"Уникальные открытия" };
function Chart({ rows, metric }) {
    const host=useRef(null);
    const [webgl,setWebgl]=useState(false);
    const [focus,setFocus]=useState(null);
    const total = Math.max(1, ...rows.map(x => x[metric] ?? 0));
    const max = Math.ceil(total / Math.pow(10, Math.floor(Math.log10(total)))) * Math.pow(10, Math.floor(Math.log10(total)));
    useEffect(() => {
        setWebgl(false);
        let done=false, dispose;
        const el=host.current;
        if(!el || !rows.some(r=>r[metric]>0)) return;
        import("./schedule-chart.js").then(m=>{
            if(done) return;
            dispose=m.mountChart(el, rows.map(r=>r[metric]), max);
            if(dispose) setWebgl(true);
        }).catch(()=>{});
        return ()=>{done=true;dispose?.();};
    },[rows,metric,max]);
    const idx=focus == null ? rows.length-1 : Math.min(focus, rows.length-1);
    const selected=rows[idx];
    const axis=[max,Math.round(max/2),0];
    return <><div className="sc-chart" aria-label={captions[metric]}>
        <div className="sc-y" aria-hidden="true">{axis.map((v,i)=><span key={i}>{n(v)}</span>)}</div>
        <div className="sc-plot">
            <div className="sc-grid" aria-hidden="true"><i/><i/><i/></div>
            <div className="sc-webgl" ref={host} aria-hidden="true"/>
            <div className="sc-bars" style={{"--columns":rows.length}} onPointerLeave={()=>setFocus(null)}>
                {rows.map((d,i)=><button type="button" className={i===idx?"sc-bar active":"sc-bar"} key={d.date}
                    title={short(d.date)+": "+(d[metric]==null?"нет данных":n(d[metric]))}
                    aria-label={short(d.date)+": "+(d[metric]==null?"нет данных":n(d[metric]))}
                    onPointerEnter={()=>setFocus(i)} onFocus={()=>setFocus(i)} onClick={()=>setFocus(i)}>
                    {!webgl && d[metric]!=null && <i style={{height:(d[metric]/max*100)+"%"}}/>}
                    {d[metric]==null && <b aria-hidden="true"/>}
                </button>)}
            </div>
            <div className="sc-axis" aria-hidden="true">{[0,Math.floor(rows.length/2),rows.length-1].map((i,k)=><span key={k}>{short(rows[i]?.date)}</span>)}</div>
        </div>
    </div><div className="sc-selected" aria-live="polite">{short(selected?.date)} <strong>{selected?.[metric] == null ? "нет данных" : n(selected[metric])}</strong></div></>;
}
export function ScheduleStatsPage(){
    const [state,setState]=useState({loading:true,data:null,error:false});
    const [period,setPeriod]=useState(14);
    const [metric,setMetric]=useState("requests");
    const [attempt,setAttempt]=useState(0);
    useEffect(()=>{
        let dead=false;
        setState(s=>({...s,loading:true,error:false}));
        api.scheduleStats().then(r=>{if(!dead)setState({data:r.stats,loading:false,error:false});})
            .catch(()=>{if(!dead)setState(s=>({...s,loading:false,error:true}));});
        return ()=>{dead=true;};
    },[attempt]);
    const d=state.data;
    const rows=useMemo(()=>d?.series?.slice(-period)??[],[d,period]);
    const activeDetail = k => {
        const v=d?.active?.[k];
        return !v?.days ? "Учёт ещё не начался" : v.days<Number(k) ? "Есть данные за "+v.days+" из "+k+" дн." : "Уникальные пользователи MAX";
    };
    return <section className="sc-page" aria-labelledby="schedule-stats-heading">
        <header className="sc-head"><div><p>Мини-приложение MAX</p><h1 id="schedule-stats-heading">Расписание</h1></div>
            <button type="button" className="btn ghost" onClick={()=>setAttempt(x=>x+1)} disabled={state.loading}>Обновить</button></header>
        {state.error && <p className="sc-notice" role="status">Не удалось загрузить статистику. Попробуйте обновить.</p>}
        {state.loading && !d && <p className="sc-notice" role="status">Загрузка статистики…</p>}
        {d && <>
        <div className="sc-kpis">
            <div><h2>Активные · 7 дней</h2><strong>{n(d.active?.["7"]?.users)}</strong><p>{activeDetail("7")}</p></div>
            <div><h2>Активные · 30 дней</h2><strong>{n(d.active?.["30"]?.users)}</strong><p>{activeDetail("30")}</p></div>
            <div><h2>Всего с сохранённым расписанием</h2><strong>{n(d.savedUsers)}</strong><p>Уникальные пользователи с настройками</p></div>
            <div><h2>Запросы · 7 дней</h2><strong>{n(d.requests7)}</strong><p>Обращения к расписанию, не люди</p></div>
        </div>
        <article className="sc-panel">
            <header><div><h2>Динамика</h2><p>По дням · Нижневартовск</p></div>
                <div className="sc-switches">
                    <div className="sc-switch" aria-label="Период">{[7,14,30].map(x=><button type="button" key={x} aria-pressed={x===period} onClick={()=>setPeriod(x)}>{x} дн.</button>)}</div>
                    <div className="sc-switch" aria-label="Показатель">{Object.keys(captions).map(x=><button type="button" key={x} aria-pressed={x===metric} onClick={()=>setMetric(x)}>{x==="requests"?"Запросы":"Активные"}</button>)}</div>
                </div>
            </header>
            <Chart rows={rows} metric={metric}/>
            <details className="sc-table"><summary>Данные по дням</summary><table><thead><tr><th>Дата</th><th>Запросы</th><th>Активные</th></tr></thead><tbody>{rows.slice().reverse().map(x=><tr key={x.date}><td>{short(x.date)}</td><td>{n(x.requests)}</td><td>{n(x.active)}</td></tr>)}</tbody></table></details>
        </article>
        <p className="sc-note">Активный пользователь — тот, кто открыл мини-приложение и вошёл через MAX. История уникальных открытий{d.trackingFrom ? " с "+short(d.trackingFrom) : " появится после начала учёта"}. Прочерк — нет данных, не ноль. Сегодняшние данные неполные.</p>
        </>}
    </section>;
}
