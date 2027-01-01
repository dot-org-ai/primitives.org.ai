/**
 * Digital Tool Providers
 *
 * Concrete implementations of entity types using third-party APIs.
 *
 * @packageDocumentation
 */

// Provider types and registry
export * from './types.js'
export {
  providerRegistry,
  createProviderRegistry,
  registerProvider,
  getProvider,
  createProvider,
  listProviders,
  defineProvider,
  type ProviderDefinition,
} from './registry.js'

// Email providers
export {
  sendgridInfo,
  sendgridProvider,
  createSendGridProvider,
  resendInfo,
  resendProvider,
  createResendProvider,
  registerEmailProviders,
  emailProviders,
} from './email/index.js'

// Messaging providers
export {
  slackInfo,
  slackProvider,
  createSlackProvider,
  twilioSmsInfo,
  twilioSmsProvider,
  createTwilioSmsProvider,
  registerMessagingProviders,
  messagingProviders,
} from './messaging/index.js'

// Spreadsheet providers
export {
  xlsxInfo,
  xlsxProvider,
  createXlsxProvider,
  googleSheetsInfo,
  googleSheetsProvider,
  createGoogleSheetsProvider,
  registerSpreadsheetProviders,
  spreadsheetProviders,
} from './spreadsheet/index.js'

// Marketing providers
export {
  mailchimpInfo,
  mailchimpProvider,
  createMailchimpProvider,
  registerMarketingProviders,
  marketingProviders,
} from './marketing/index.js'

// Media providers
export {
  cloudinaryInfo,
  cloudinaryProvider,
  createCloudinaryProvider,
  registerMediaProviders,
  mediaProviders,
} from './media/index.js'

// Task providers
export {
  todoistInfo,
  todoistProvider,
  createTodoistProvider,
  registerTaskProviders,
  taskProviders,
} from './tasks/index.js'

// Finance providers
export {
  stripeInfo,
  stripeProvider,
  createStripeProvider,
  registerFinanceProviders,
  financeProviders,
} from './finance/index.js'

// Support providers
export {
  zendeskInfo,
  zendeskProvider,
  createZendeskProvider,
  registerSupportProviders,
  supportProviders,
} from './support/index.js'

// Project management providers
export {
  linearInfo,
  linearProvider,
  createLinearProvider,
  registerProjectManagementProviders,
  projectManagementProviders,
} from './project-management/index.js'

// Knowledge providers
export {
  notionInfo,
  notionProvider,
  createNotionProvider,
  registerKnowledgeProviders,
  knowledgeProviders,
} from './knowledge/index.js'

// CRM providers
export {
  hubspotInfo,
  hubspotProvider,
  createHubSpotProvider,
  registerCRMProviders,
  crmProviders,
} from './crm/index.js'

// E-commerce providers
export {
  shopifyInfo,
  shopifyProvider,
  createShopifyProvider,
  registerEcommerceProviders,
  ecommerceProviders,
} from './ecommerce/index.js'

// Development providers
export {
  githubInfo,
  githubProvider,
  createGitHubProvider,
  registerDevelopmentProviders,
  developmentProviders,
} from './development/index.js'

// Forms providers
export {
  typeformInfo,
  typeformProvider,
  createTypeformProvider,
  registerFormsProviders,
  formsProviders,
} from './forms/index.js'

// Analytics providers
export {
  mixpanelInfo,
  mixpanelProvider,
  createMixpanelProvider,
  registerAnalyticsProviders,
  analyticsProviders,
} from './analytics/index.js'

// Video conferencing providers
export {
  zoomInfo,
  zoomProvider,
  createZoomProvider,
  googleMeetInfo,
  googleMeetProvider,
  createGoogleMeetProvider,
  teamsInfo,
  teamsProvider,
  createTeamsProvider,
  jitsiInfo,
  jitsiProvider,
  createJitsiProvider,
  registerVideoConferencingProviders,
  videoConferencingProviders,
} from './video-conferencing/index.js'

// Calendar providers
export {
  googleCalendarInfo,
  googleCalendarProvider,
  createGoogleCalendarProvider,
  registerCalendarProviders,
  calendarProviders,
} from './calendar/index.js'

// Storage providers
export {
  s3Info,
  s3Provider,
  createS3Provider,
  registerStorageProviders,
  storageProviders,
} from './storage/index.js'

import { emailProviders } from './email/index.js'
import { messagingProviders } from './messaging/index.js'
import { spreadsheetProviders } from './spreadsheet/index.js'
import { marketingProviders } from './marketing/index.js'
import { mediaProviders } from './media/index.js'
import { taskProviders } from './tasks/index.js'
import { financeProviders } from './finance/index.js'
import { knowledgeProviders } from './knowledge/index.js'
import { supportProviders } from './support/index.js'
import { projectManagementProviders } from './project-management/index.js'
import { crmProviders } from './crm/index.js'
import { ecommerceProviders } from './ecommerce/index.js'
import { developmentProviders } from './development/index.js'
import { formsProviders } from './forms/index.js'
import { analyticsProviders } from './analytics/index.js'
import { videoConferencingProviders } from './video-conferencing/index.js'
import { calendarProviders } from './calendar/index.js'
import { storageProviders } from './storage/index.js'

/**
 * Every built-in provider, for `$.extend(providers(builtinProviders))`
 */
export const builtinProviders = [
  ...emailProviders,
  ...messagingProviders,
  ...spreadsheetProviders,
  ...marketingProviders,
  ...mediaProviders,
  ...taskProviders,
  ...financeProviders,
  ...knowledgeProviders,
  ...supportProviders,
  ...projectManagementProviders,
  ...crmProviders,
  ...ecommerceProviders,
  ...developmentProviders,
  ...formsProviders,
  ...analyticsProviders,
  ...videoConferencingProviders,
  ...calendarProviders,
  ...storageProviders,
]

/**
 * Register all built-in providers in the global registry
 */
export function registerAllProviders(): void {
  for (const provider of builtinProviders) provider.register()
}

/**
 * IDs of all built-in providers, grouped by single-word tool category.
 *
 * Each ID is the adapter's own `info.id`, so it can be passed to `getProvider` or
 * `createProvider` once `registerAllProviders` has run. Its prefix can differ from
 * the category key.
 */
export const allProviders = {
  // Message category (email, messaging)
  email: ['email.sendgrid', 'email.resend'],
  messaging: ['messaging.slack', 'messaging.twilio-sms'],

  // Productivity
  calendar: ['calendar.google-calendar', 'calendar.cal-com'],
  task: ['tasks.todoist'],

  // Project management & Code
  project: ['project-management.linear'],
  code: ['development.github'],

  // Business
  sales: ['crm.hubspot'],
  finance: ['finance.stripe'],
  support: ['support.zendesk'],
  marketing: ['marketing.mailchimp'],
  commerce: ['ecommerce.shopify'],

  // Content
  knowledge: ['knowledge.notion'],
  media: ['media.cloudinary'],
  form: ['forms.typeform'],
  analytics: ['analytics.mixpanel'],

  // Office suite
  document: [], // TODO: Google Docs, Office365, Markdown providers
  spreadsheet: ['spreadsheet.xlsx', 'spreadsheet.google-sheets'],
  presentation: [], // TODO: Google Slides, PowerPoint providers

  // Communication
  meeting: ['video-conferencing.zoom', 'meeting.google-meet', 'meeting.teams', 'meeting.jitsi'],

  // Infrastructure
  storage: ['storage.s3'],

  // Signature (e-sign)
  signature: [], // TODO: DocuSign, DocuSeal providers
} as const
