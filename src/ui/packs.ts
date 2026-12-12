import catalog from './catalog.json';
import {messages} from './messages';
export const dictionary:Record<string,readonly string[]>={...messages,...catalog};
export const builtin:Record<string,string>={'zh-Hant':'繁體中文', en:'English', ja:'日本語'};
export interface Pack {version:1; locale:string; name:string; messages:Record<string,string>}
export const template=(locale:string,name:string):Pack=>({version:1,locale,name,messages:Object.fromEntries(Object.keys(dictionary).map(k=>[k,'']))});
const vars=(s:string)=>(s.match(/\{\w+\}/g)??[]).sort().join(',');
export function parsePack(raw:string):Pack{
 const data=JSON.parse(raw.replace(/^\uFEFF/,''));
 if(data?.version!==1||typeof data.locale!=='string'||!/^([A-Za-z]{2,3})(-[A-Za-z0-9]{2,8})*$/.test(data.locale)
  || typeof data.name!=='string'||!data.name.trim()||data.name.length>50||!data.messages||typeof data.messages!=='object'||Array.isArray(data.messages))throw Error();
 const locale=Intl.getCanonicalLocales(data.locale)[0];
 if(Object.hasOwn(builtin,locale))throw Error();
 const output:Record<string,string>=Object.create(null);
 for(const [key,item] of Object.entries(data.messages)){
   if(!Object.hasOwn(dictionary,key)||item==='')continue;
   if(typeof item!=='string'||!item.trim()||item.length>3000||vars(item)!==vars(key))throw Error();
   output[key]=item;
 }
 if(!Object.keys(output).length)throw Error();
 return {version:1,locale,name:data.name.trim(),messages:output};
}
export function translate(key:string,language:string,packs:Record<string,Pack>){
 if(language==='zh-Hant'||!Object.hasOwn(dictionary,key))return key;
 return packs[language]?.messages[key]??dictionary[key][language==='ja'?1:0]??key;
}
