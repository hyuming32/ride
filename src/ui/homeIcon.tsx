
export const styles = {
  illustrated: '彩色插畫',
  minimal: '極簡線條',
  classic: '經典色塊',
  tech: '深色科技',
  retro: '復古機械',
};
export type Style = keyof typeof styles;
const key = 'ridewell-dev-theme';
let active: Style = 'illustrated';
try {
  const saved = localStorage.getItem(key);
  if (saved && Object.hasOwn(styles, saved)) active = saved as Style;
} catch { /* use default */ }
export function currentStyle() { return active; }
export function changeStyle(style: Style) {
  active = style;
  try { localStorage.setItem(key, style); return true; } catch { return false; }
}
export type Section = 'energy'|'charge'|'maintenance'|'dues'|'cost'|'calendar'|'reminder'|'settings';
const maintenanceArtworkRevision = '?v=2';

export function Banner({name,style=active}:{name:Section;style?:Style}) {
  if(style==="classic") return null;
  const revision = name === 'maintenance' ? '?v=3' : '';
  return <img className="scene" alt="" width="720" height="240" src={'/themes/'+style+'/banner-'+name+'.svg'+revision} />;
}
export function HomeIcon({name,style=active}:{name:Section;style?:Style}) {
  return <Glyph id={name==='energy'?'fuel':name} style={style}/>;
}
export function Glyph({id,style=active}:{id:string;style?:Style}) {
  if(style==="classic") return null;
  const revision = id === 'maintenance' || id === 'tools' || id === 'ledger' ? maintenanceArtworkRevision : '';
  return <img className="home-icon" alt="" width="52" height="52" src={'/themes/'+style+'/'+id+'.svg'+revision}/>;
}
const icons: Record<string,string> = {
 'energy/new?kind=fuel':'fuel','energy/new?kind=charge':'plug','energy/history':'history','energy/efficiency':'efficiency','energy/cost':'calculator',
 'maintenance/category/oil':'oil','maintenance/category/tires':'tire','maintenance/category/brakes':'brake','maintenance/category/battery':'battery','maintenance/category/filters':'filter','maintenance/category/repairs':'maintenance',
 'maintenance/category/bulbs':'bulb','maintenance/category/aircon':'aircon',
 'maintenance/service':'ledger','maintenance/notes':'notes','maintenance/advanced':'sliders','maintenance/report':'report','maintenance/trip':'trip',
 'dues/inspection':'inspection','dues/license':'tax','dues/road':'road','dues/insurance':'insurance','dues/history':'history',
 'cost/overview':'cost','cost/report':'report','cost/records':'coins','cost/categories':'pie','cost/yearly':'year','cost/depreciation':'depreciation','cost/trend':'chart',
 'settings/vehicle':'vehicle','settings/language':'language','settings/appearance':'palette','settings/units':'units','settings/drive':'cloud','settings/exchange':'transfer','settings/preferences':'sliders','settings/about':'info',
 'energy/import':'transfer','energy/import-charge':'transfer','maintenance/import':'transfer','maintenance/topics':'notes','vehicles/new':'vehicle',
 'energy':'fuel','maintenance':'maintenance','dues':'dues','cost':'cost','calendar':'calendar','reminders':'reminder','settings':'settings',
};
export function glyphFor(path:string){
 return icons[path] ?? icons[path.split('?')[0]] ?? icons[path.split('/').slice(0,2).join('/')];
}
