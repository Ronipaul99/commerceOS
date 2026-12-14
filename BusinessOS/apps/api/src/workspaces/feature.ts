import { Module } from "@nestjs/common";
import type { Type } from "@nestjs/common";
import { AuditCapture } from "../audit-history/capture.js";
import { AuditHistoryController } from "../audit-history/controller.js";
import { AuditHistoryService } from "../audit-history/service.js";
import type { AuditFixturePolicy } from "../audit-history/service.js";
import { BranchSettingsController } from "../branch-settings/controller.js";
import { BranchSettingsService } from "../branch-settings/service.js";
import type { BranchPolicy } from "../branch-settings/service.js";
import { BusinessProfileController } from "../business-profile/controller.js";
import { BusinessProfileService } from "../business-profile/service.js";
import type { BusinessProfilePolicy } from "../business-profile/service.js";
import { CatalogTaxonomyController } from "../catalog-taxonomy/controller.js";
import { CatalogTaxonomyService } from "../catalog-taxonomy/service.js";
import type { CatalogTaxonomyPolicy } from "../catalog-taxonomy/service.js";
import { EmployeeController, StaffInviteAcceptanceController } from "../employees/controller.js";
import { EmployeeService } from "../employees/service.js";
import type { EmployeeFixturePolicy } from "../employees/service.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import { ImportCommitController } from "../import-commit/controller.js";
import { FixtureImportTargets } from "../import-commit/fixture-targets.js";
import { CommitRejected } from "../import-commit/model.js";
import { ImportCommitService } from "../import-commit/service.js";
import { ImportController } from "../imports/controller.js";
import { ImportService } from "../imports/service.js";
import type { ImportFixturePolicy } from "../imports/service.js";
import { FixtureExportProjection } from "../import-commit/export-projection.js";
import { MerchantExportController, MerchantPrivacyController } from "../merchant-export/controller.js";
import { MerchantAuthority } from "../merchant-export/model.js";
import type { MerchantExportPolicy } from "../merchant-export/model.js";
import { MerchantPrivacy } from "../merchant-export/privacy.js";
import { MerchantReports } from "../merchant-export/reports.js";
import { OnboardingController } from "../onboarding/controller.js";
import { OnboardingService } from "../onboarding/service.js";
import type { OnboardingFixturePolicy } from "../onboarding/service.js";
import { RoleAdministrationController } from "../role-administration/controller.js";
import { RoleAdministrationService } from "../role-administration/service.js";
import type { RoleAdministrationPolicy } from "../role-administration/service.js";
import { WorkspaceController } from "./controller.js";
import { WorkspaceService } from "./service.js";

type WorkspaceOptions = {
  probes?: Type[]; branchPolicy?: BranchPolicy; rolePolicy?: RoleAdministrationPolicy; profilePolicy?: BusinessProfilePolicy;
  onboardingPolicy?: OnboardingFixturePolicy; importPolicy?: ImportFixturePolicy;
  employeePolicy?: EmployeeFixturePolicy;
  auditPolicy?: AuditFixturePolicy;
  merchantExportPolicy?: MerchantExportPolicy;
  catalogPolicy?: CatalogTaxonomyPolicy;
};

export function workspaceFeature(identity: OwnerIdentity,
  { probes = [], branchPolicy, rolePolicy, profilePolicy, onboardingPolicy, importPolicy, employeePolicy, auditPolicy,
    merchantExportPolicy, catalogPolicy }: WorkspaceOptions) {
  if (identity.stageGoogleOnly && (!identity.stageRolePilot || !rolePolicy || profilePolicy || onboardingPolicy || importPolicy || employeePolicy
      || auditPolicy || merchantExportPolicy || catalogPolicy || probes.length)) {
    throw new Error("Staging workspace composition requires the isolated role pilot");
  }
  const service = new WorkspaceService(identity);
  const catalog = catalogPolicy && new CatalogTaxonomyService(identity, service, catalogPolicy);
  const capture = auditPolicy ? new AuditCapture(identity.keys.lookup, auditPolicy.capture) : undefined;
  const audit = auditPolicy && capture ? new AuditHistoryService(identity, service, auditPolicy, capture) : undefined;
  if (merchantExportPolicy && (!auditPolicy || !importPolicy?.commitEnabled || merchantExportPolicy.artifactKey.length !== 32
      || merchantExportPolicy.proofKey.length !== 32 || merchantExportPolicy.artifactKey.equals(merchantExportPolicy.proofKey))) {
    throw new Error("Merchant data needs isolated source, audit capture and distinct protected keys");
  }
  const merchantAuthority = merchantExportPolicy && new MerchantAuthority(identity, service, {
    ...merchantExportPolicy,
    exportAllowed: tenant => !!auditPolicy?.capture(tenant) && !!importPolicy?.commitEnabled?.(tenant) && merchantExportPolicy.exportAllowed(tenant),
    privacyAllowed: tenant => !!auditPolicy?.capture(tenant) && !!importPolicy?.commitEnabled?.(tenant) && merchantExportPolicy.privacyAllowed(tenant),
  });
  const projection = merchantAuthority && new FixtureExportProjection(identity.keys.sealing);
  const reports = merchantAuthority && projection && capture && new MerchantReports(identity, merchantAuthority, projection, capture);
  const privacy = merchantAuthority && projection && capture && new MerchantPrivacy(identity, merchantAuthority, projection, capture);
  const roles = rolePolicy ? new RoleAdministrationService(identity, service, rolePolicy, capture) : undefined;
  if (employeePolicy && !roles) throw new Error("Staff invitations require the existing role service");
  const employees = employeePolicy && roles ? new EmployeeService(identity, service, roles, employeePolicy, capture) : undefined;
  const profile = profilePolicy ? new BusinessProfileService(identity, service, profilePolicy, capture) : undefined;
  const branchAccess = roles?.branchAccess ?? branchPolicy;
  const branches = branchAccess ? new BranchSettingsService(identity, service, branchAccess, capture) : undefined;
  const onboarding = onboardingPolicy ? new OnboardingService(identity, service, onboardingPolicy, branches, profile, capture) : undefined;
  const targets = importPolicy?.commitEnabled ? new FixtureImportTargets(importPolicy, identity.keys.sealing, capture) : undefined;
  const previewPolicy: ImportFixturePolicy | undefined = importPolicy && targets ? {
    ...importPolicy,
    async readAuthority(tx, scope, kind) {
      if (!importPolicy.commitEnabled?.(scope.tenantId)) return importPolicy.readAuthority(tx, scope, kind);
      try { return await targets.authority(tx, scope, kind); }
      catch (error) {
        if (error instanceof CommitRejected && error.code === "IMPORT_AUTHORITY_UNAVAILABLE") return;
        throw error;
      }
    },
  } : importPolicy;
  const imports = previewPolicy ? new ImportService(identity, service, previewPolicy, branches) : undefined;
  const commits = importPolicy && targets ? new ImportCommitService(identity, service, importPolicy, targets, branches, capture) : undefined;
  class Workspaces {}
  Module({
    controllers: [WorkspaceController, ...probes, ...(catalog ? [CatalogTaxonomyController] : []), ...(branches ? [BranchSettingsController] : []),
      ...(roles ? [RoleAdministrationController] : []), ...(profile ? [BusinessProfileController] : []),
      ...(onboarding ? [OnboardingController] : []), ...(imports ? [ImportController] : []), ...(commits ? [ImportCommitController] : []),
      ...(employees ? [EmployeeController, StaffInviteAcceptanceController] : []), ...(audit ? [AuditHistoryController] : []),
      ...(reports && privacy ? [MerchantExportController, MerchantPrivacyController] : [])],
    providers: [
      { provide: WorkspaceService, useValue: service },
      ...(catalog ? [{ provide: CatalogTaxonomyService, useValue: catalog }] : []),
      ...(branches ? [{ provide: BranchSettingsService, useValue: branches }] : []),
      ...(roles ? [{ provide: RoleAdministrationService, useValue: roles }] : []),
      ...(profile ? [{ provide: BusinessProfileService, useValue: profile }] : []),
      ...(onboarding ? [{ provide: OnboardingService, useValue: onboarding }] : []),
      ...(imports ? [{ provide: ImportService, useValue: imports }] : []),
      ...(commits ? [{ provide: ImportCommitService, useValue: commits }] : []),
      ...(employees ? [{ provide: EmployeeService, useValue: employees }] : []),
      ...(audit ? [{ provide: AuditHistoryService, useValue: audit }] : []),
      ...(reports ? [{ provide: MerchantReports, useValue: reports }] : []),
      ...(privacy ? [{ provide: MerchantPrivacy, useValue: privacy }] : []),
    ],
  })(Workspaces);
  return {
    module: Workspaces,
    memberships: (userId: string) => service.activeMemberships(userId),
    scope: { resolve: service.resolve },
  };
}
