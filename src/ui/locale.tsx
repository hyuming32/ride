import { createContext,useContext,useEffect,useState,type ReactNode } from 'react';
import {builtin,translate,parsePack,type Pack} from './packs';
type Translate=(message:string,params?:Record<string,string|number>)=>string;
const installed:Record<string,Pack>=Object.create(null);
const packKey='ridewell.languagePacks';
const storageKey='ridewell.language';
let initial='zh-Hant';
try {
 for(const data of JSON.parse(localStorage.getItem(packKey)??'[]')){
  try{const pack=parsePack(JSON.stringify(data));installed[pack.locale]=pack}catch{}
 }
 const saved=localStorage.getItem(storageKey);
 if(saved&&(Object.hasOwn(builtin,saved)||installed[saved]))initial=saved;
}catch{}
export const languages:Record<string,string>={...builtin,...Object.fromEntries(Object.values(installed).map(p=>[p.locale,p.name]))};
export function isLanguage(v:string){return Object.hasOwn(languages,v)}
export function install(pack:Pack){
 const next={...installed,[pack.locale]:pack};
 localStorage.setItem(packKey,JSON.stringify(Object.values(next)));
 installed[pack.locale]=pack;
 languages[pack.locale]=pack.name;
}
const LocaleContext=createContext<{language:string;setLanguage:(s:string)=>void;t:Translate}>({language:initial,setLanguage:()=>{},t:s=>s});
export function LocaleProvider({children}:{children:ReactNode}){
 const [state,set]=useState({language:initial});
 const {language}=state;
 function setLanguage(s:string){if(isLanguage(s))set({language:s})}
 useEffect(()=>{
  document.documentElement.lang=language;
  try{localStorage.setItem(storageKey,language)}catch{}
 },[language]);
 const t:Translate=(message,params={})=>translate(message,language,installed).replace(/\{(\w+)\}/g,(match,key)=>Object.hasOwn(params,key)?String(params[key]):match);
 return <LocaleContext.Provider value={{language,setLanguage,t}}>{children}</LocaleContext.Provider>
}
export function useLocale(){return useContext(LocaleContext)}
