export type CountLocation = {
  branchId: string;
  locationId: string;
  branchLabel: string;
  locationLabel: string;
  policyVersion: number;
  maxLines: number;
  secondCount: boolean;
  zeroStockVariantIds: readonly string[];
  counters: Readonly<Record<string,string>>;
  reviewers: readonly string[];
};

export type CountPolicy = {
  enabled(tenant: string): boolean;
  accepting(tenant: string): boolean;
  locations(tenant: string): readonly CountLocation[];
};
