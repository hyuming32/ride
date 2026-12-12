import {useState} from 'react';
import {install,isLanguage,useLocale} from './locale';
import {dictionary,parsePack,template} from './packs';
import {download} from '../data/exchange';
export function LanguageTools(){
 const {t,setLanguage}=useLocale();
 const [notice,setNotice]=useState('');
 async function read(file:File){
  try{
   if(file.size>2_000_000)throw Error();
   const p=parsePack(await file.text());
   if(isLanguage(p.locale)&&!window.confirm(t('覆寫已安裝的語言包？')))return;
   try{install(p)}catch{setNotice(t('儲存語言包失敗'));return}
   const count=Object.keys(dictionary).length-Object.keys(p.messages).length;
   setLanguage(p.locale);
   setNotice(t('已匯入語言包')+' · '+p.name+(count?' · '+count+' '+t('缺少翻譯，將顯示英文'):''));
  }catch{setNotice(t('語言包格式錯誤'))}
 }
 return <>
  <label className="upload button">{t('匯入語言包')} (.json)<input type="file" accept=".json,application/json" onChange={e=>{
   const f=e.target.files?.[0];e.target.value='';if(f)void read(f)
  }}/></label>
  <button type="button" onClick={()=>download('RideWell-template.json',JSON.stringify(template('fr','Français'),null,2),'application/json')}>{t('下載翻譯範本')}</button>
  <small>{t('語言包僅儲存在此瀏覽器')}</small>
  {notice&&<p role="status">{notice}</p>}
 </>
}
