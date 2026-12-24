import {BookingController} from "../social-bookings/controller.js";
import {SocialBookings,bookingDestination} from "../social-bookings/service.js";
import type {BookingPolicy} from "../social-bookings/service.js";
import {bookingEvent,BookingVerification} from "../social-bookings/verification.js";
import {SocialSessions,sessionSource} from "../social-sessions/service.js";
import type {SocialPolicy} from "../social-sessions/model.js";
import {SocialSessionController} from "../social-sessions/controller.js";
import {SocialVerification} from "../social-sessions/verification.js";
import {Quotations} from "../quotations/service.js";
import type {Policy as QuotationPolicy} from "../quotations/model.js";
import {QuotationController} from "../quotations/controller.js";
import {QuotationVerification} from "../quotations/verification.js";
import type { EnquiryPolicy } from "../enquiries/model.js";
import { Enquiries } from "../enquiries/service.js";
import { EnquiryController } from "../enquiries/controller.js";
import { EnquiryVerification } from "../enquiries/verification.js";
import { Customers } from "../customers/service.js";
import { CustomerController } from "../customers/controller.js";
import { CustomerVerification } from "../customers/verification.js";
import { SupplierBills } from "../supplier-bills/service.js";
import { BillController } from "../supplier-bills/controller.js";
import { BillVerification } from "../supplier-bills/verification.js";
import { GoodsReceipts } from "../goods-receipts/service.js";
import { ReceiptController } from "../goods-receipts/controller.js";
import { ReceiptVerification } from "../goods-receipts/verification.js";
import type { ReceiptPolicy } from "../goods-receipts/model.js";
import { PurchaseController } from "../purchase-orders/controller.js";
import { PurchaseOrders } from "../purchase-orders/service.js";
import type { PurchasePolicy } from "../purchase-orders/model.js";
import { PurchaseVerification } from "../purchase-orders/verification.js";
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
import { CatalogMediaController } from "../catalog-products/media.controller.js";
import { CatalogMediaService } from "../catalog-products/media.js";
import type { MediaPolicy } from "../catalog-products/images.js";
import { PricingController } from "../pricing/controller.js";
import { PricingService } from "../pricing/service.js";
import type { InventoryFixture } from "../inventory/model.js";
import { ReservationExpiry } from "../inventory/reservation-expiry.js";
import { ReservationVerification } from "../inventory/verification.js";
import { MonitorController } from "../inventory/monitor-controller.js";
import { StockMonitor } from "../inventory/stock-monitor.js";
import { StockSweep } from "../inventory/stock-sweep.js";
import { MonitorVerification } from "../inventory/verification.js";
import { StockTransfers } from "../inventory/stock-transfers.js";
import { TransferController } from "../inventory/transfer-controller.js";
import { TransferVerification } from "../inventory/verification.js";
import { StockCounts } from "../inventory/stock-counts.js";
import { CountController } from "../inventory/count-controller.js";
import { CountVerification } from "../inventory/verification.js";
import { Adjustments } from "../inventory/adjustments.js";
import { AdjustmentController } from "../inventory/adjustment-controller.js";
import { AdjustmentVerification } from "../inventory/verification.js";
import { Reservations } from "../inventory/reservations.js";
import { ReservationController } from "../inventory/reservation-controller.js";
import { InventoryController } from "../inventory/controller.js";
import { InventoryService } from "../inventory/service.js";
import { OpeningTarget } from "../inventory/openings.js";
import { StockVerification } from "../inventory/verification.js";
import { Ledger } from "../inventory/ledger.js";
import type { PricingFixture } from "../pricing/evaluator.js";
import { CatalogProductsController } from "../catalog-products/controller.js";
import { CatalogProductsService } from "../catalog-products/service.js";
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
import { Suppliers } from "../suppliers/service.js";
import { SupplierController } from "../suppliers/controller.js";
import { WorkspaceController } from "./controller.js";
import { WorkspaceService } from "./service.js";

type WorkspaceOptions = {
  probes?: Type[]; branchPolicy?: BranchPolicy; rolePolicy?: RoleAdministrationPolicy; profilePolicy?: BusinessProfilePolicy;
  onboardingPolicy?: OnboardingFixturePolicy; importPolicy?: ImportFixturePolicy;
  employeePolicy?: EmployeeFixturePolicy;
  auditPolicy?: AuditFixturePolicy;
  merchantExportPolicy?: MerchantExportPolicy;
  catalogPolicy?: CatalogTaxonomyPolicy;
  pricing?: PricingFixture;
  inventory?: InventoryFixture;
  billPolicy?: ReceiptPolicy;
  socialPolicy?: SocialPolicy;
  bookingPolicy?: BookingPolicy;
  quotationPolicy?: QuotationPolicy;
  enquiryPolicy?: EnquiryPolicy;
  customerMergePolicy?: (tenant:string)=>boolean;
  customerPolicy?: (tenant:string)=>boolean;
  receiptPolicy?: ReceiptPolicy;
  purchasePolicy?: PurchasePolicy;
  supplierAccess?: (tenant: string) => boolean;
  mediaPolicy?: MediaPolicy;
  productPolicy?: CatalogTaxonomyPolicy;
};

export function workspaceFeature(identity: OwnerIdentity,
  { probes = [], branchPolicy, rolePolicy, profilePolicy, onboardingPolicy, importPolicy, employeePolicy, auditPolicy,
    merchantExportPolicy, catalogPolicy, productPolicy, mediaPolicy, pricing, inventory, supplierAccess, purchasePolicy, receiptPolicy, billPolicy, customerPolicy, customerMergePolicy, enquiryPolicy, quotationPolicy, socialPolicy, bookingPolicy }: WorkspaceOptions) {
  if (identity.stageGoogleOnly && (!identity.stageRolePilot || !rolePolicy || profilePolicy || onboardingPolicy || importPolicy || employeePolicy
      || auditPolicy || merchantExportPolicy || catalogPolicy || productPolicy || mediaPolicy || pricing || inventory || supplierAccess || purchasePolicy || receiptPolicy || billPolicy || customerPolicy || customerMergePolicy || enquiryPolicy || quotationPolicy || socialPolicy || bookingPolicy || probes.length)) {
    throw new Error("Staging workspace composition requires the isolated role pilot");
  }
  const service = new WorkspaceService(identity);
  const orders = purchasePolicy && supplierAccess && new PurchaseOrders(identity,service,supplierAccess,purchasePolicy);
  const suppliers = supplierAccess && new Suppliers(identity,service,supplierAccess);
  const catalog = catalogPolicy && new CatalogTaxonomyService(identity, service, catalogPolicy);
  if (productPolicy && !catalogPolicy) throw new Error("Catalog products need a taxonomy policy");
  const products = productPolicy && catalogPolicy && new CatalogProductsService(identity, service,
    { entitled: tenant => catalogPolicy.entitled(tenant) && productPolicy.entitled(tenant) });
  if (mediaPolicy && (!products || mediaPolicy.signingKey.length !== 32)) throw new Error("Invalid catalog media configuration");
  const media = products && mediaPolicy && new CatalogMediaService(products, mediaPolicy);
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
  if (pricing && (!products || !branches || !auditPolicy || pricing.key.length !== 32
    || Object.values(identity.keys).some(key => pricing.key.equals(key)))) throw new Error("Pricing needs catalog, branches, audit and a dedicated key");
  const prices = pricing && products && branches && capture && auditPolicy &&
    new PricingService(products, branches, capture, auditPolicy.capture, pricing);
  const onboarding = onboardingPolicy ? new OnboardingService(identity, service, onboardingPolicy, branches, profile, capture) : undefined;
  const ledger = inventory && products && branches && capture && auditPolicy
    && new Ledger(products,branches,capture,auditPolicy.capture,inventory);
  if (inventory && (!ledger || inventory.key.length !== 32 || pricing?.key.equals(inventory.key)
    || Object.values(identity.keys).some(key=>inventory.key.equals(key)))) throw new Error("Invalid inventory configuration");
  const stock = ledger && new InventoryService(ledger,identity,service);
  const monitor=stock && ledger && inventory?.monitor && roles && new StockMonitor(ledger,inventory.monitor,stock,service,roles);
  const transfers=stock && ledger && inventory?.transfers && roles && new StockTransfers(ledger,inventory.transfers,stock,service,roles);
  const counts=stock && ledger && inventory?.counts && roles && new StockCounts(ledger,inventory.counts,stock,service,roles);
  const adjustments=stock && ledger && inventory?.adjustments && roles &&
    new Adjustments(ledger,inventory.adjustments,stock,service,roles);
  const customers = customerPolicy && new Customers(identity,service,customerPolicy,customerMergePolicy);
  const quotations = customers && customerPolicy && quotationPolicy && prices && ledger &&
    new Quotations(identity,service,customers,customerPolicy,quotationPolicy,prices,ledger);
  const enquiries = customers && customerPolicy && enquiryPolicy && new Enquiries(identity,service,customers,customerPolicy,enquiryPolicy,mediaPolicy);
  const bills = billPolicy && receiptPolicy && orders && stock && adjustments && inventory?.adjustments && supplierAccess && purchasePolicy &&
    new SupplierBills(identity,service,stock,adjustments,inventory.adjustments,(tenant,member,action)=>
      supplierAccess(tenant) && !!purchasePolicy.authorize(tenant,member) && receiptPolicy(tenant,member,"read") &&
      billPolicy(tenant,member,action));
  const receipts = receiptPolicy && orders && stock && adjustments && inventory?.adjustments && supplierAccess && purchasePolicy &&
    new GoodsReceipts(identity,service,stock,adjustments,inventory.adjustments,
      (tenant,member,action)=>supplierAccess(tenant) && !!purchasePolicy.authorize(tenant,member) && receiptPolicy(tenant,member,action));
  const destination=bookingPolicy && inventory?.reservations && bookingDestination(inventory.reservations,bookingPolicy);
  const holds = stock && ledger && inventory?.reservations && new Reservations(ledger,destination?.scoped??inventory.reservations,stock,service,roles,
    socialPolicy ? sessionSource : undefined);
  const sessions = holds && customers && ledger && customerPolicy && socialPolicy &&
    new SocialSessions(identity,service,customers,customerPolicy,socialPolicy,ledger,holds,
      bookingPolicy && destination && prices ? async(tx,tenant,branch,id,source,request)=>{
        if(bookingPolicy.enabled(tenant))await bookingEvent(tx,tenant,branch,id,source,request);
      }:undefined);
  const bookings=sessions && customers && prices && ledger && holds && bookingPolicy && destination &&
    new SocialBookings(sessions,customers,prices,ledger,holds,identity,bookingPolicy,destination);
  const targets = importPolicy?.commitEnabled ? new FixtureImportTargets(importPolicy, identity.keys.sealing, new OpeningTarget(ledger), capture) : undefined;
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
    controllers: [WorkspaceController, ...(bookings ? [BookingController] : []), ...probes, ...(sessions ? [SocialSessionController] : []), ...(quotations ? [QuotationController] : []), ...(enquiries ? [EnquiryController] : []), ...(customers ? [CustomerController] : []), ...(bills ? [BillController] : []), ...(receipts ? [ReceiptController] : []), ...(orders ? [PurchaseController] : []), ...(suppliers ? [SupplierController] : []), ...(catalog ? [CatalogTaxonomyController] : []),
      ...(monitor ? [MonitorController] : []), ...(transfers ? [TransferController] : []), ...(counts ? [CountController] : []), ...(adjustments ? [AdjustmentController] : []), ...(holds ? [ReservationController] : []), ...(stock ? [InventoryController] : []), ...(prices ? [PricingController] : []),
      ...(media ? [CatalogMediaController] : []),
      ...(products ? [CatalogProductsController] : []), ...(branches ? [BranchSettingsController] : []),
      ...(roles ? [RoleAdministrationController] : []), ...(profile ? [BusinessProfileController] : []),
      ...(onboarding ? [OnboardingController] : []), ...(imports ? [ImportController] : []), ...(commits ? [ImportCommitController] : []),
      ...(employees ? [EmployeeController, StaffInviteAcceptanceController] : []), ...(audit ? [AuditHistoryController] : []),
      ...(reports && privacy ? [MerchantExportController, MerchantPrivacyController] : [])],
    providers: [
      { provide: WorkspaceService, useValue: service },
      ...(bookings && bookingPolicy ? [
        {provide:SocialBookings,useValue:bookings},
        {provide:BookingVerification,useValue:new BookingVerification(identity.db,bookingPolicy.enabled)},
      ] : []),
      ...(sessions && customerPolicy ? [
        {provide:SocialSessions,useValue:sessions},
        {provide:SocialVerification,useValue:new SocialVerification(identity.db,customerPolicy)},
      ] : []),
      ...(quotations && customerPolicy ? [
        {provide:Quotations,useValue:quotations},
        {provide:QuotationVerification,useValue:new QuotationVerification(identity.db,customerPolicy)},
      ] : []),
      ...(enquiries && customerPolicy ? [
        {provide:Enquiries,useValue:enquiries},
        {provide:EnquiryVerification,useValue:new EnquiryVerification(identity.db,customerPolicy)},
      ] : []),
      ...(customers && customerPolicy ? [
        {provide:Customers,useValue:customers},
        {provide:CustomerVerification,useValue:new CustomerVerification(identity.db,customerPolicy)},
      ] : []),
      ...(bills && supplierAccess ? [
        {provide:SupplierBills,useValue:bills},
        {provide:BillVerification,useValue:new BillVerification(identity.db,supplierAccess)},
      ] : []),
      ...(receipts && supplierAccess ? [
        {provide:GoodsReceipts,useValue:receipts},
        {provide:ReceiptVerification,useValue:new ReceiptVerification(identity.db,supplierAccess)},
      ] : []),
      ...(orders && supplierAccess ? [
        {provide:PurchaseOrders,useValue:orders},
        {provide:PurchaseVerification,useValue:new PurchaseVerification(identity.db,supplierAccess)},
      ] : []),
      ...(suppliers ? [{ provide: Suppliers, useValue: suppliers }] : []),
      ...(catalog ? [{ provide: CatalogTaxonomyService, useValue: catalog }] : []),
      ...(stock && inventory ? [{ provide: StockVerification, useValue: new StockVerification(identity.db, inventory.enabled) }] : []),
      ...(monitor && ledger && inventory?.monitor ? [
        {provide:StockMonitor,useValue:monitor},
        {provide:StockSweep,useValue:new StockSweep(identity.db,ledger,inventory.monitor)},
        {provide:MonitorVerification,useValue:new MonitorVerification(identity.db,inventory.enabled)},
      ]:[]),
      ...(transfers && inventory?.transfers ? [
        {provide:StockTransfers,useValue:transfers},
        {provide:TransferVerification,useValue:new TransferVerification(identity.db,inventory.enabled)},
      ]:[]),
      ...(counts && inventory?.counts ? [
        {provide:StockCounts,useValue:counts},
        {provide:CountVerification,useValue:new CountVerification(identity.db,inventory.enabled)},
      ] : []),
      ...(adjustments && inventory ? [
        {provide:Adjustments,useValue:adjustments},
        {provide:AdjustmentVerification,useValue:new AdjustmentVerification(identity.db,inventory.enabled)},
      ] : []),
      ...(holds && ledger && inventory ? [
        {provide: ReservationExpiry, useValue: new ReservationExpiry(identity.db,ledger)},
        {provide: ReservationVerification, useValue: new ReservationVerification(identity.db,inventory.enabled)},
      ] : []),
      ...(holds ? [{ provide: Reservations, useValue: holds }] : []),
      ...(stock ? [{ provide: InventoryService, useValue: stock }] : []),
      ...(prices ? [{ provide: PricingService, useValue: prices }] : []),
      ...(media ? [{ provide: CatalogMediaService, useValue: media }] : []),
      ...(products ? [{ provide: CatalogProductsService, useValue: products }] : []),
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
