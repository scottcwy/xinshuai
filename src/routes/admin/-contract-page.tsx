import {
  AdminContractPage,
  type AdminContractRiskOperation,
} from '@/components/admin/admin-state';

export interface AdminContractPageConfig {
  title: string;
  description: string;
  endpoint: string;
  queryEndpoint?: string;
  fields: string;
  errorCodes: string;
  workflow?: readonly string[];
  riskOperations?: readonly AdminContractRiskOperation[];
}

export function AdminContractRoutePage(config: AdminContractPageConfig) {
  return <AdminContractPage {...config} />;
}
