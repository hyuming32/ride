import { DisplayUnitsProvider } from './ui/displayUnits';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { automaticSwap } from './core/energy';
import { planSeries } from './core/recurringDues';
import { addMonths, recordTime, today } from './core/time';
import { SHARED, type Reminder, type Settings, type Tables, type Vehicle } from './data/model';
import { defaultSettings, newRow, repo, tableNames, touch } from './data/repo';
import { Calendar, Cost, CostMenu, costSections, Dashboard, Dues, DuesMenu, dueSections } from './ui/dashboard';
import { Context, mileageRecords, type Dataset } from './ui/context';
import { ServiceImport } from './ui/serviceImport';
import { EnergyRoutes } from './ui/energy';
import { Advanced, Maintenance, NoteDetail, NotesPage, Report, ServicePage, serviceSections, Trip } from './ui/maintenance';
import { registerWorker, useReminderNotifications } from './ui/notify';
import { requestPersistentStorage } from './data/storage';
import { Reminders } from './ui/reminders';
import { SettingsMenu, SettingsPage, settingSections } from './ui/settings';
import { LocaleProvider, useLocale } from './ui/locale';
import { CostReport } from './ui/report';
import { Page } from './ui/shared';
import { VehicleEditor, Vehicles, VehicleSettings } from './ui/vehicles';
import './style.css';

function useLoaded<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<{ key: string; value?: T; error?: boolean }>();
  useEffect(() => {
    let active = true;
    let revision = 0;
    const reload = () => {
      const request = ++revision;
      void load().then(value => {
        if (active && request === revision) setState({ key, value });
      }).catch(() => {
        if (active && request === revision) setState({ key, error: true });
      });
    };
    const unsubscribe = repo.subscribe(reload);
    reload();
    return () => { active = false; unsubscribe(); };
    // A key change invalidates the current loader and its pending reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state?.key === key ? state : undefined;
}

function Loading({ error }: { error?: boolean }) {
  const { t } = useLocale();
  return <Page title="RideWell"><p role={error ? 'alert' : 'status'}>{error ? t('無法讀取本機資料，請重新載入。') : t('讀取本機資料…')}</p></Page>;
}

const noReminders: Reminder[] = [];

function RoutesApp() {
  const result = useLoaded('vehicles', async () => {
    const [vehicles, photos, energy, services, checks, notes, reminders] = await Promise.all([
      repo.list('vehicles'), repo.list('photos'), repo.list('energy_logs'), repo.list('services'), repo.list('adv_checks'), repo.list('notes'),
      repo.list('reminders', SHARED),
    ]);
    const cards = vehicles.map(vehicle => {
      const rows = [...energy.filter(row => !row.odometerMissing && !automaticSwap(row)), ...services, ...checks, ...notes].filter(row => row.vehicleId === vehicle.id && (!vehicle.meterResetAt || row.at >= vehicle.meterResetAt));
      const recent = rows.sort((a, b) => recordTime(b.at) - recordTime(a.at))[0];
      return { ...vehicle, odometer: recent?.odometer ?? vehicle.meterResetKm ?? vehicle.odometer };
    });
    return { vehicles: cards, photos, reminders };
  });
  const value = result?.value;
  useReminderNotifications(value?.reminders ?? noReminders);
  if (!value) return <Loading error={result?.error} />;
  return <Routes>
    <Route path="/" element={value.vehicles.length === 1 ? <Navigate replace to={'/v/' + value.vehicles[0].id} /> : <Navigate replace to="/vehicles" />} />
    <Route path="/vehicles" element={<Vehicles vehicles={value.vehicles} photos={value.photos} />} />
    <Route path="/vehicles/new" element={<VehicleEditor back="/vehicles" />} />
    <Route path="/v/:vehicleId/*" element={<OpenVehicle />} />
    <Route path="*" element={<Navigate replace to="/" />} />
  </Routes>;
}

function OpenVehicle() {
  const { vehicleId = '' } = useParams();
  const result = useLoaded(vehicleId, async () =>
    Object.fromEntries(await Promise.all(tableNames.map(async table => [table, await repo.list(table, table === 'reminders' ? SHARED : vehicleId)]))) as Dataset);
  const data = result?.value;
  const vehicle = data?.vehicles.find(row => row.id === vehicleId);
  if (!data) return <Loading error={result?.error} />;
  if (!vehicle) return <Navigate replace to="/vehicles" />;
  return <VehicleApp key={vehicleId} vehicle={vehicle} data={data} />;
}

function useMonthlySwap(vehicle: Vehicle, settings: Settings, odometer: number, existing: Tables['energy_logs'][]) {
  const { monthlySwapDay: day, monthlySwapAmount: amount } = settings;
  const currentDate = today();
  const month = currentDate.slice(0, 7);
  const active = vehicle.powertrain !== 'gas' && !!day && amount !== undefined;
  const alreadyLogged = existing.some(row => row.chargeMode === 'swap' && row.at.startsWith(month));
  useEffect(() => {
    if (!active || !day || amount === undefined || alreadyLogged) return;
    const lastDay = Number(new Date(Date.parse(addMonths(month + '-01', 1)) - 86_400_000).toISOString().slice(8, 10));
    const due = month + '-' + String(Math.min(day, lastDay)).padStart(2, '0');
    if (due > currentDate) return;
    void repo.postMonthlySwap({
      ...newRow(vehicle.id), at: due + 'T12:00:00+08:00', odometer, amount, place: '',
      note: '換電月租自動入帳', kind: 'charge', chargeMode: 'swap',
    }).catch(error => console.error('換電月租入帳失敗', error));
  }, [active, amount, alreadyLogged, currentDate, day, month, odometer, vehicle.id]);
}

function useDueSeries(vehicle: Vehicle, settings: Settings) {
  const currentDate = today();
  const seriesKey = JSON.stringify(settings.dueSeries ?? []);
  useEffect(() => {
    const series = JSON.parse(seriesKey) as NonNullable<Settings['dueSeries']>;
    if (!series.length) return;
    let active = true;
    void repo.list('dues', vehicle.id, true).then(existing => {
      if (!active) return;
      const dues = planSeries(series, existing, vehicle.id, currentDate, { newRow, touch });
      if (dues.length) return repo.save({ dues });
    }).catch(error => console.error('每年固定費用產生失敗', error));
    return () => { active = false; };
  }, [seriesKey, vehicle.id, currentDate]);
}

function VehicleApp({ vehicle, data }: { vehicle: Vehicle; data: Dataset }) {
  const [defaults] = useState(() => defaultSettings(vehicle.id));
  const settings = [...data.settings].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0] ?? defaults;
  const root = '/v/' + vehicle.id;
  const odometer = mileageRecords(data, vehicle).at(-1)?.odometer ?? vehicle.odometer;
  useMonthlySwap(vehicle, settings, odometer, data.energy_logs);
  useDueSeries(vehicle, settings);
  const saveSettings = async (next: Settings) => { await repo.save({ settings: [touch(next)] }); };

  return <Context.Provider value={{ vehicle, settings, data, root, odometer, saveSettings }}>
    <Routes>
      <Route index element={<Dashboard />} />
      <Route path="energy/*" element={<EnergyRoutes />} />
      <Route path="maintenance" element={<Maintenance />} />
      <Route path="maintenance/topics" element={<NotesPage />} />
      <Route path="maintenance/import" element={<ServiceImport />} />
      <Route path="maintenance/service" element={<ServicePage />} />
      {(Object.keys(serviceSections) as (keyof typeof serviceSections)[]).map(section =>
        <Route key={section} path={'maintenance/category/' + section} element={<ServicePage key={section} section={section} />} />)}
      <Route path="maintenance/notes" element={<NotesPage />} />
      <Route path="maintenance/notes/:noteId" element={<NoteDetail />} />
      <Route path="maintenance/advanced" element={<Advanced />} />
      <Route path="maintenance/report" element={<Report />} />
      <Route path="maintenance/trip" element={<Trip />} />
      <Route path="dues" element={<DuesMenu />} />
      {(Object.keys(dueSections) as (keyof typeof dueSections)[]).map(section =>
        <Route key={section} path={'dues/' + section} element={<Dues key={section} section={section} />} />)}
      <Route path="cost" element={<CostMenu />} />
      <Route path="cost/report" element={<CostReport />} />
      {(Object.keys(costSections) as (keyof typeof costSections)[]).map(section =>
        <Route key={section} path={'cost/' + section} element={<Cost key={section} section={section} />} />)}
      <Route path="calendar" element={<Calendar />} />
      <Route path="reminders" element={<Reminders />} />
      <Route path="settings" element={<SettingsMenu />} />
      {(Object.keys(settingSections) as (keyof typeof settingSections)[]).map(section =>
        <Route key={section} path={'settings/' + section} element={<SettingsPage key={section} section={section} />} />)}
      <Route path="settings/vehicle" element={<VehicleSettings />} />
      <Route path="*" element={<Navigate to={root} replace />} />
    </Routes>
  </Context.Provider>;
}

registerWorker();
void requestPersistentStorage();
createRoot(document.getElementById('root')!).render(<LocaleProvider><DisplayUnitsProvider><HashRouter><RoutesApp /></HashRouter></DisplayUnitsProvider></LocaleProvider>);
