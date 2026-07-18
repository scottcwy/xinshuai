import { AdminContractPage } from '@/components/admin/admin-state';

export interface AdminContractPageConfig {
  title: string;
  description: string;
  endpoint: string;
  queryEndpoint?: string;
  fields: string;
  errorCodes: string;
}

export function AdminContractRoutePage(config: AdminContractPageConfig) {
  return <AdminContractPage {...config} />;
}
