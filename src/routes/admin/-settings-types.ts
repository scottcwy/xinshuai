export interface AdminSettingOption {
  label: string;
  value: string;
}

export interface AdminSetting {
  name: string;
  title: string;
  type: 'text' | 'password' | 'textarea' | 'number' | 'switch' | 'select';
  placeholder?: string;
  options?: AdminSettingOption[];
  tip?: string;
  min?: number;
  step?: number;
  group: string;
  tab: string;
  defaultValue?: string;
}

export interface AdminSettingGroup {
  name: string;
  title: string;
  description?: string;
  tab: string;
}

export interface AdminSettingTab {
  name: string;
  title: string;
}

export interface AdminConfigSchema {
  tabs: AdminSettingTab[];
  groups: AdminSettingGroup[];
  settings: AdminSetting[];
  values: Record<string, string>;
}

export interface AdminCustomConfig {
  key: string;
  value: string;
}
