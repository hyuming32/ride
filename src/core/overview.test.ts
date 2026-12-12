import {describe,it,expect} from 'vitest';
import {costSummary,costs} from './cost';
import {parsePack,translate,dictionary} from '../ui/packs';
import {preTripItems,maintenanceRules} from './maintenance';
import type {Bundle} from '../data/model';
const inc={parking:true,fine:false,other:true,etc:true};
const data={energy_logs:[{kind:'fuel',amount:40,at:'2026-01-15T23:59:00+08:00'},{amount:400,at:'2026-01-15',deletedAt:'2026'}],services:[{amount:50,at:'2026-01-16'}],dues:[{kind:'insurance',amount:620,paidOn:'2026-01-08',months:2},{amount:100}],expenses:[{amount:15,at:'2026-01-15',kind:'parking'},{amount:300,kind:'fine',at:'2026-01-15'}]} as unknown as Bundle;
describe('cost overview',()=>{
 it('matches cumulative and annual totals',()=>{
 expect(costSummary(data,inc).total).toBe(725);
 expect(costSummary(data,inc,'2026-01-01','2026-12-31').total).toBe(costs(data,inc,2026).total);
 });
 it('counts whole days, excludes unpaid and removed items, splits monthly payments',()=>{
 expect(costSummary(data,inc,'2026-01-15','2026-01-15').groups).toEqual({energy:40,service:0,dues:10,extra:15});
 expect(costSummary(data,inc,'2027-01-01').total).toBe(0);
 expect(costSummary(data,inc,'2026-02-01','2026-02-08').total+costSummary(data,inc,'2026-02-09','2026-02-28').total).toBe(310)
 })
});
describe('language packs',()=>{
 it('validates format and falls back to English',()=>{
 const p=parsePack(JSON.stringify({locale:'fr',name:'Français',version:1,messages:{'設定':'Réglages'}}));
 expect(translate('設定','fr',{fr:p})).toBe('Réglages');
 expect(translate('行前檢查','fr',{fr:p})).toBe('Pre-trip Check');
 expect(()=>parsePack(JSON.stringify({...p,locale:'en'}))).toThrow();
 expect(()=>parsePack(JSON.stringify({...p,messages:{'設定':'{wrong}'}}))).toThrow();
 });
 it('has all built-in inspection and service texts for cars and motorcycles',()=>{
 for(const type of ['car','moto'] as const)for(const powertrain of ['gas','ev','phev'] as const){
 const v={type,powertrain};for(const key of [...preTripItems(v).map(i=>i.name),...maintenanceRules(v).flatMap(i=>[i.system,i.name,i.note])]){
 expect(dictionary[key],key).toHaveLength(2);
 }}});
});
