import { Link } from 'react-router-dom';
import { useRide } from './context';
import { Banner, Glyph, glyphFor, type Section } from './homeIcon';
import { useLocale } from './locale';
import { Page } from './shared';

type MenuItem = { label: string; path: string };
type MenuIcon = Section;

export function SectionMenu({ title, icon, items }: { title: string; icon: MenuIcon; items: MenuItem[] }) {
  const { root } = useRide();
  const { t } = useLocale();
  return <Page title={title} back={root} layout="section-menu">
    <Banner name={icon}/>
    <nav aria-label={t(title)}>
      {items.map(item => <Link key={item.path} to={root + '/' + item.path}>
        <Glyph id={glyphFor(item.path) ?? (icon === 'energy' ? 'fuel' : icon)}/><span>{t(item.label)}</span><span aria-hidden="true">›</span>
      </Link>)}
    </nav>
  </Page>;
}
