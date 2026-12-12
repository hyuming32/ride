import { useDisplayUnits } from './displayUnits';
import {useState} from 'react';
import {Link} from 'react-router-dom';
import {costSummary} from '../core/cost';
import {today} from '../core/time';
import {dueTypes,expenseTypes} from '../data/model';
import {useRide} from './context';
import {Glyph} from './homeIcon';
import {useLocale} from './locale';
import {Page,Segments,Field} from './shared';
import './costOverview.css';

const categories=[
  ['energy','加油／充電','fuel','#e99a09'],
  ['service','保養維修','maintenance','#008a78'],
  ['dues','驗車稅金保險','dues','#4964ce'],
  ['extra','其他支出','coins','#be5183'],
] as const;
const names:Record<string,string>={...dueTypes,...expenseTypes,fuel:'加油',charge:'充電',services:'保養維修',advanced:'進階保養'};

export function CostOverview(){
  const { money, amount, units } = useDisplayUnits();
  const {root,data,settings,vehicle}=useRide();
  const {t}=useLocale();
  const now=today(), thisYear=now.slice(0,4);
  const [mode,setMode]=useState<'year'|'range'|'all'>('year');
  const [year,setYear]=useState(thisYear);
  const [start,setStart]=useState(thisYear+'-01-01');
  const [end,setEnd]=useState(now);
  const invalid=mode==='range' && (!start || !end || start>end);
  const from=mode==='year'?year+'-01-01':mode==='range'?start:undefined;
  const to=mode==='year'?year+'-12-31':mode==='range'?end:undefined;
  const {total,groups,details,years}=costSummary(data,settings.include,from,to);
  const yearsList=[...new Set([thisYear,year,...years])].sort().reverse();
  const percent=(n:number)=>total>0?(n/total*100).toFixed(1)+'%':'—';
  let offset=0;
  const slices=categories.map(([key,,,color])=>{
    const begin=offset;
    offset+=total>0?groups[key]/total*100:0;
    return color+' '+begin+'% '+offset+'%';
  });
  return <Page title="養車成本總表" back={root+'/cost'} layout="cost-overview">
    <Segments options={{year:'年度',range:'自訂期間',all:'全部累計'}} current={mode} change={setMode}/>
    {mode==='year' && <Field label="年度"><select value={year} onChange={e=>setYear(e.target.value)}>
      {yearsList.map(y=><option key={y}>{y}</option>)}</select></Field>}
    {mode==='range' && <div className="pair">
      <Field label="開始日期"><input type="date" value={start} onChange={e=>setStart(e.target.value)}/></Field>
      <Field label="結束日期"><input type="date" value={end} onChange={e=>setEnd(e.target.value)}/></Field>
    </div>}
    {invalid ? <p role="alert" className="warning">{t(start&&end?'結束日期不可早於開始日期':'請選擇起訖日期')}</p> :
    <section className="summary-sheet">
      <div className="summary-top" aria-live="polite">
        <div className="cost-ring" aria-hidden="true" style={{background:total>0?'conic-gradient('+slices.join(',')+')':'#dce4ef'}}/>
        <div><small>{vehicle.name} · {mode==='all'?t('全部累計'):mode==='year'?year:start+' – '+end}</small>
        <h2>{t('養車總支出')}</h2><strong>{money(total)}</strong>
        {total===0&&<small>{t('此期間沒有計入的支出')}</small>}</div>
      </div>
      <table aria-label={t('養車成本總表')}>
        <thead><tr><th>{t('支出類別')}</th><th>{t('金額')} ({units.currency})</th><th>{t('占比')}</th></tr></thead>
        <tbody>{categories.map(([key,label,icon,color])=>{
          return <tr key={key}>
            <th scope="row"><div><Glyph id={key==='energy'&&vehicle.powertrain==='ev'?'charge':icon}/>{t(label)}</div>
            <span className="cost-meter"><i style={{background:color,width:total>0?groups[key]/total*100+'%':'0%'}}/></span></th>
            <td>{amount(groups[key])}</td><td><i style={{background:color}}/>{percent(groups[key])}</td>
          </tr>
        })}</tbody>
        <tfoot><tr><th>{t('合計')}</th><td>{amount(total)}</td><td>{total>0?'100%':'—'}</td></tr></tfoot>
      </table>
      {total>0 && <details key={mode+year+start+end}><summary>{t('查看細項占比')}</summary>
      {categories.map(([key,label])=>groups[key]!==0&&<section key={key}>
        <h3>{t(label)}</h3>
        {Object.entries(details[key]).map(([id,v])=>v!==0&&<div className="split-line" key={id}>
          <span>{t(key==='dues'&&id==='other'?'其他':names[id]??id)}</span><strong>{money(v)}</strong><span>{percent(v)}</span>
        </div>)}
      </section>)}</details>}
    </section>}
    <small className="cost-guide">{units.currency !== 'TWD' && <>{t('換算匯率：1 TWD = {rate} {currency}', { rate: units.rate, currency: units.currency })}<br/></>}{t('占比以總支出計算。驗車、稅金與保險只計已繳款項。跨月攤提按月計算，未滿整月按天數分配。')}
      {' '}<Link to={root+'/cost/categories'}>{t('設定計入的其他支出')} ›</Link></small>
  </Page>
}
