/**
 * business-as-code/finance — the outcome-contract economic substrate.
 *
 * Source of truth for the economic primitives of the agentic economy:
 * Money/Cost/Budget value types, Account/Card/Ledger/Identity payment types,
 * Pricing, OutcomeContract, ProofPredicate, SLAPolicy, RefundContract,
 * AuthorityBoundary, and the FinanceProvider/Merchant ports.
 *
 * Finance is foundational here because it is the core of the default OKRs
 * (Revenue / Growth / Profit). `services-as-software` and `digital-tools`
 * consume these primitives directly from here.
 *
 * Importable via the `business-as-code/finance` subpath export.
 *
 * @packageDocumentation
 */

// Money + Cost + Budget + spend-control
export type {
  FiatCurrency,
  StablecoinCurrency,
  CryptoCurrency,
  Currency,
  Money,
  Cost,
  Budget,
  BudgetScope,
  SpendControl,
  CostModel,
} from './types.js'

// Account + transfer
export type { Account, AccountSpec, TransferOpts, TransferResult } from './account.js'

// Card (Issuing)
export type { Card, CardSpec } from './card.js'

// Ledger
export type { LedgerEntry, LedgerLine } from './ledger.js'
export type {
  BookScope,
  BookLine,
  BookTransaction,
  BookStatement,
  BookEvent,
  Books,
} from './books.js'
export { BookError, replayBooks } from './books.js'

// Purchases: delegated authority, quoted terms and delivery evidence on one receipt
export type { Price } from './wire.js'
export { TermsError, moneyOf, priceOf } from './wire.js'
export type {
  AttestedResult,
  DelegatedAct,
  DelegatedOperation,
  Delegation,
  DeliveryResult,
  DeliveryStatus,
  DeliveryTerms,
  PurchaseEvent,
  PurchaseQuote,
  PurchaseReceipt,
  Purchases,
  ResultRecord,
} from './purchase.js'
export {
  authorizeAct,
  compareReceipt,
  evaluateDelivery,
  explainPrice,
  replayPurchases,
} from './purchase.js'
export type {
  CatalogChange,
  CatalogEntries,
  CatalogEntry,
  CatalogItem,
  CatalogRule,
  CatalogSnapshot,
  FieldValue,
} from './offer-catalog.js'
export { selectCatalog } from './offer-catalog.js'
export type { CostBasis, PriceDecision, PriceInputs, PricePolicy } from './price-decision.js'
export { decidePrice } from './price-decision.js'
export type {
  Exposure,
  PricingEvent,
  PurchaseExposure,
  QuotePricing,
  RecordedDecision,
} from './offer-pricing.js'
export type { CatalogOffer, OfferGraph, OfferPath, OfferedDefinition } from './offer-graph.js'
export { offersUsing } from './offer-graph.js'

// The offers of a startup definition, also at business-as-code/offer
export type { Offer } from './offer.js'
export { checkOffer, compareOffers, offerMoney } from './offer.js'

// Settlement: supplier bills, sponsor funding, collections and draws
export type {
  AdvanceSettlement,
  Allocation,
  AllocationSource,
  CollectionAgreement,
  CreditSettlement,
  DiscountAgreement,
  DrawLimit,
  DrawSettlement,
  FundingAgreement,
  MovementKind,
  ObligationSettlement,
  RecoveryTerms,
  SaleSettlement,
  Settlement,
  SettlementAgreement,
  SettlementAuthorization,
  SettlementEvent,
  SettlementMovement,
  SettlementSale,
  SupplierObligation,
} from './settlement.js'
export { drawOf, replaySettlement, saleOf, settlementBookEvents } from './settlement.js'

// Identity (cross-provider)
export type { AgentIdentity, AgentMerchant } from './identity.js'

// ProofPredicate union + factories
export type { ProofPredicate } from './proof-predicate.js'
export {
  SchemaMatch,
  EvaluatorPass,
  HumanSign,
  External,
  LoadBearingPass,
  OverallFloor,
  UnmetRequirementsPass,
  AND,
  OR,
} from './proof-predicate.js'

// Outcome contract + proof of result
export type {
  OutcomeContract,
  OutcomeContractBase,
  OutcomeContractWithExpiresAt,
  OutcomeContractWithTimeoutDays,
  OutcomeContractWithTiers,
  ProofOfResult,
} from './outcome-contract.js'
export { resolveOutcomeAmount } from './outcome-contract.js'

// SLA policy
export type { SLAPolicy, SLATarget } from './sla.js'

// Refund contract + catalog
export type { RefundContractRef } from './refund.js'
export { RefundContracts } from './refund.js'

// Authority boundary + catalog
export type { AuthorityBoundaryRef } from './authority.js'
export { AuthorityBoundaries } from './authority.js'

// Pricing factories — type + value merged on the same name (Pricing.outcome(...), etc.)
export type {
  OutcomeTier,
  PerInvocationTier,
  MeteredEntry,
  CompositeBase,
  SubscriptionPlan,
  PercentOfBasis,
} from './pricing.js'
export { Pricing, money } from './pricing.js'
export type { Pricing as PricingValue } from './pricing.js'

// Provider port + capabilities
export type {
  FinanceProvider,
  ProviderCapabilities,
  ProviderRail,
  ChargeOpts,
  ChargeResult,
  RefundResult,
  EscrowHandle,
  ReleaseResult,
  SubscribeOpts,
  Subscription,
  MeterEvent,
} from './port.js'

// Merchant / Connect provisioning (product-line + hosted checkout + payout)
export type {
  MerchantCapable,
  PriceInterval,
  ProvisionProductOpts,
  ProvisionedProduct,
  CheckoutOpts,
  CheckoutSession,
  PayoutOpts,
  PayoutResult,
} from './merchant.js'
