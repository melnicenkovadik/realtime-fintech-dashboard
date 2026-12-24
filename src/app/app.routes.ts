import { Routes } from '@angular/router';
import { DashboardPage } from './dashboard/dashboard-page';
import { SettingsPage } from './settings/settings-page';

export const routes: Routes = [
  { path: '', component: DashboardPage, title: 'Dashboard | Realtime market dashboard' },
  { path: 'settings', component: SettingsPage, title: 'Settings | Realtime market dashboard' },
  { path: '**', redirectTo: '' },
];
