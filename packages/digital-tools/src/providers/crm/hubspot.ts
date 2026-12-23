/**
 * HubSpot CRM Provider
 *
 * Concrete implementation of CRMProvider using HubSpot CRM API v3.
 *
 * @packageDocumentation
 */

import { thrownError } from '@org.ai/types'
import { getLogger } from 'ai-functions'
import type {
  CRMProvider,
  ProviderConfig,
  ProviderHealth,
  ProviderInfo,
  CreateContactOptions,
  CRMContactData,
  ContactListOptions,
  PaginatedResult,
  CreateDealOptions,
  DealData,
  DealListOptions,
  CreateActivityOptions,
  CRMActivityData,
} from '../types.js'
import { defineProvider, withDefaults } from '../registry.js'
import { refuseOptions } from '../refuse-options.js'

const HUBSPOT_API_URL = 'https://api.hubapi.com/crm/v3'

// =============================================================================
// HubSpot API Response Types
// =============================================================================

/** HubSpot contact properties from API */
interface HubSpotContactProperties {
  firstname?: string
  lastname?: string
  email?: string
  phone?: string
  company?: string
  jobtitle?: string
  hubspot_owner_id?: string
  createdate?: string
  lastmodifieddate?: string
  [key: string]: string | undefined
}

/** HubSpot contact response from API */
interface HubSpotContact {
  id: string
  properties: HubSpotContactProperties
  createdAt?: string
  updatedAt?: string
}

/** HubSpot deal properties from API */
interface HubSpotDealProperties {
  dealname?: string
  amount?: string
  deal_currency_code?: string
  dealstage?: string
  hs_deal_stage_probability?: string
  associatedcontactid?: string
  associatedcompanyid?: string
  hubspot_owner_id?: string
  closedate?: string
  createdate?: string
  hs_lastmodifieddate?: string
  hs_date_entered_closedwon?: string
  hs_date_entered_closedlost?: string
  [key: string]: string | undefined
}

/** HubSpot deal response from API */
interface HubSpotDeal {
  id: string
  properties: HubSpotDealProperties
  createdAt?: string
  updatedAt?: string
}

/** An activity of HubSpot: a call, an email, a meeting, a note or a task */
interface HubSpotActivity {
  id: string
  properties: Record<string, string | null | undefined>
  createdAt?: string
}

/**
 * The object of HubSpot for each type of activity, with its properties for the subject and the body.
 * A note has no subject. The last one is the ID of the association from the activity to a contact.
 *
 * @see https://developers.hubspot.com/docs/api-reference/crm-associations-v4/guide
 */
const ACTIVITIES = {
  call: { objects: 'calls', subject: 'hs_call_title', body: 'hs_call_body', toContact: 194 },
  email: { objects: 'emails', subject: 'hs_email_subject', body: 'hs_email_text', toContact: 198 },
  meeting: {
    objects: 'meetings',
    subject: 'hs_meeting_title',
    body: 'hs_meeting_body',
    toContact: 200,
  },
  note: { objects: 'notes', subject: undefined, body: 'hs_note_body', toContact: 202 },
  task: { objects: 'tasks', subject: 'hs_task_subject', body: 'hs_task_body', toContact: 204 },
} as const
type ActivityType = keyof typeof ACTIVITIES

/** The most records that HubSpot reads at once */
const BATCH_SIZE = 100

/** HubSpot paginated list response */
interface HubSpotListResponse<T> {
  results: T[]
  total?: number
  paging?: {
    next?: {
      after: string
    }
  }
}

/** HubSpot error response */
interface HubSpotErrorResponse {
  message?: string
  status?: string
  category?: string
}

/**
 * HubSpot provider info
 */
export const hubspotInfo: ProviderInfo = {
  id: 'crm.hubspot',
  name: 'HubSpot',
  description: 'HubSpot CRM platform for managing contacts, deals, and activities',
  category: 'crm',
  website: 'https://www.hubspot.com',
  docsUrl: 'https://developers.hubspot.com/docs/api/overview',
  requiredConfig: ['accessToken'],
  optionalConfig: ['baseUrl'],
}

/** A date of a record, if HubSpot gives it. It gives `null` for a property without a value. */
function dateOf<Name extends string>(name: Name, value: string | null | undefined) {
  return (value ? { [name]: new Date(value) } : {}) as { [Key in Name]?: Date }
}

/**
 * Map HubSpot contact properties to CRMContactData
 */
function mapContactFromHubSpot(contact: HubSpotContact): CRMContactData {
  const props = contact.properties || {}
  return {
    id: contact.id,
    firstName: props['firstname'] || '',
    lastName: props['lastname'] || '',
    ...(props['email'] != null && { email: props['email'] }),
    ...(props['phone'] != null && { phone: props['phone'] }),
    ...(props['company'] != null && { company: props['company'] }),
    ...(props['jobtitle'] != null && { title: props['jobtitle'] }),
    ...(props['hubspot_owner_id'] != null && { ownerId: props['hubspot_owner_id'] }),
    ...dateOf('createdAt', props['createdate'] || contact.createdAt),
    ...dateOf('updatedAt', props['lastmodifieddate'] || contact.updatedAt),
  }
}

/**
 * Map HubSpot deal properties to DealData
 */
function mapDealFromHubSpot(deal: HubSpotDeal): DealData {
  const props = deal.properties || {}
  return {
    id: deal.id,
    name: props['dealname'] || '',
    ...(props['amount'] && { value: parseFloat(props['amount']) }),
    ...(props['deal_currency_code'] != null && { currency: props['deal_currency_code'] }),
    stage: props['dealstage'] || '',
    ...(props['hs_deal_stage_probability'] && {
      probability: parseFloat(props['hs_deal_stage_probability']),
    }),
    ...(props['associatedcontactid'] != null && { contactId: props['associatedcontactid'] }),
    ...(props['associatedcompanyid'] != null && { companyId: props['associatedcompanyid'] }),
    ...(props['hubspot_owner_id'] != null && { ownerId: props['hubspot_owner_id'] }),
    ...dateOf('closeDate', props['closedate']),
    ...dateOf('createdAt', props['createdate'] || deal.createdAt),
    ...dateOf('updatedAt', props['hs_lastmodifieddate'] || deal.updatedAt),
    ...dateOf('wonAt', props['hs_date_entered_closedwon']),
    ...dateOf('lostAt', props['hs_date_entered_closedlost']),
  }
}

/**
 * Map a HubSpot activity to CRMActivityData
 */
function mapActivityFromHubSpot(
  type: ActivityType,
  activity: HubSpotActivity,
  contactId: string
): CRMActivityData {
  const props = activity.properties || {}
  const { subject, body } = ACTIVITIES[type]
  return {
    id: activity.id,
    type,
    subject: (subject && props[subject]) || '',
    ...(props[body] && { body: props[body] }),
    contactId,
    ownerId: props['hubspot_owner_id'] || '',
    // For a task, this is when it is due
    ...(type === 'task' && dateOf('dueDate', props['hs_timestamp'])),
    ...dateOf('createdAt', activity.createdAt),
  }
}

/**
 * Create HubSpot CRM provider
 */
export function createHubSpotProvider(config: ProviderConfig): CRMProvider {
  let accessToken: string
  let baseUrl: string

  // Helper function to associate deal with contact
  async function associateDealWithContact(dealId: string, contactId: string): Promise<void> {
    try {
      const response = await fetch(
        `${baseUrl}/objects/deals/${dealId}/associations/contacts/${contactId}/deal_to_contact`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
        }
      )

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }
    } catch (error) {
      // Log but don't throw - association is optional
      getLogger().warn('Failed to associate deal with contact:', thrownError(error, 'The request'))
    }
  }

  // Helper function to associate deal with company
  async function associateDealWithCompany(dealId: string, companyId: string): Promise<void> {
    try {
      const response = await fetch(
        `${baseUrl}/objects/deals/${dealId}/associations/companies/${companyId}/deal_to_company`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
        }
      )

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }
    } catch (error) {
      // Log but don't throw - association is optional
      getLogger().warn('Failed to associate deal with company:', thrownError(error, 'The request'))
    }
  }

  /** Asks for JSON. Any error is thrown, with the message of HubSpot. */
  async function requestJson<T>(url: string, body?: object): Promise<T> {
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      ...(body && { body: JSON.stringify(body) }),
    })
    if (!response.ok) {
      const { message } = (await response.json().catch(() => ({}))) as HubSpotErrorResponse
      throw new Error(message || `HTTP ${response.status}`)
    }
    return (await response.json()) as T
  }

  /** The activities of one type that belong to a contact */
  async function activitiesOf(type: ActivityType, contactId: string): Promise<CRMActivityData[]> {
    const { objects, subject, body } = ACTIVITIES[type]
    const ids: string[] = []
    let after: string | undefined
    do {
      // Only version 4 lists associations in pages
      const page = await requestJson<HubSpotListResponse<{ toObjectId: string | number }>>(
        `${baseUrl.replace(/\/v3$/, '/v4')}/objects/contacts/${encodeURIComponent(
          contactId
        )}/associations/${objects}${after ? `?after=${encodeURIComponent(after)}` : ''}`
      )
      ids.push(...page.results.map(({ toObjectId }) => String(toObjectId)))
      after = page.paging?.next?.after
    } while (after)

    const activities: CRMActivityData[] = []
    for (let start = 0; start < ids.length; start += BATCH_SIZE) {
      const { results, errors } = await requestJson<{
        results: HubSpotActivity[]
        errors?: { message?: string }[]
      }>(`${baseUrl}/objects/${objects}/batch/read`, {
        properties: [...(subject ? [subject] : []), body, 'hs_timestamp', 'hubspot_owner_id'],
        inputs: ids.slice(start, start + BATCH_SIZE).map((id) => ({ id })),
      })
      if (errors?.length) {
        throw new Error(errors[0]?.message || `HubSpot did not give all ${objects}`)
      }
      activities.push(...results.map((item) => mapActivityFromHubSpot(type, item, contactId)))
    }
    return activities
  }

  return {
    info: hubspotInfo,

    async initialize(cfg: ProviderConfig): Promise<void> {
      cfg = withDefaults(cfg, config)
      accessToken = cfg.accessToken as string
      baseUrl = (cfg.baseUrl as string) || HUBSPOT_API_URL

      if (!accessToken) {
        throw new Error('HubSpot access token is required')
      }
    },

    async healthCheck(): Promise<ProviderHealth> {
      const start = Date.now()
      try {
        const response = await fetch(`${baseUrl}/objects/contacts?limit=1`, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
        })

        return {
          healthy: response.ok,
          latencyMs: Date.now() - start,
          message: response.ok ? 'Connected' : `HTTP ${response.status}`,
          checkedAt: new Date(),
        }
      } catch (error) {
        return {
          healthy: false,
          latencyMs: Date.now() - start,
          message: error instanceof Error ? error.message : 'Unknown error',
          checkedAt: new Date(),
        }
      }
    },

    async dispose(): Promise<void> {
      // No cleanup needed
    },

    async createContact(contact: CreateContactOptions): Promise<CRMContactData> {
      const properties: Record<string, string> = {
        firstname: contact.firstName,
        lastname: contact.lastName,
      }

      if (contact.email) properties['email'] = contact.email
      if (contact.phone) properties['phone'] = contact.phone
      if (contact.company) properties['company'] = contact.company
      if (contact.title) properties['jobtitle'] = contact.title

      // Add custom fields
      if (contact.customFields) {
        for (const [key, value] of Object.entries(contact.customFields)) {
          if (value !== undefined && value !== null) {
            properties[key] = String(value)
          }
        }
      }

      try {
        const response = await fetch(`${baseUrl}/objects/contacts`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ properties }),
        })

        if (!response.ok) {
          const errorData = (await response.json().catch(() => ({}))) as HubSpotErrorResponse
          throw new Error(errorData.message || `HTTP ${response.status}`)
        }

        const data = (await response.json()) as HubSpotContact
        return mapContactFromHubSpot(data)
      } catch (error) {
        throw new Error(
          `Failed to create contact: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async getContact(contactId: string): Promise<CRMContactData | null> {
      try {
        const response = await fetch(`${baseUrl}/objects/contacts/${contactId}`, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
        })

        if (response.status === 404) {
          return null
        }

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }

        const data = (await response.json()) as HubSpotContact
        return mapContactFromHubSpot(data)
      } catch (error) {
        throw new Error(
          `Failed to get contact: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async updateContact(
      contactId: string,
      updates: Partial<CreateContactOptions>
    ): Promise<CRMContactData> {
      const properties: Record<string, string> = {}

      if (updates.firstName !== undefined) properties['firstname'] = updates.firstName
      if (updates.lastName !== undefined) properties['lastname'] = updates.lastName
      if (updates.email !== undefined) properties['email'] = updates.email
      if (updates.phone !== undefined) properties['phone'] = updates.phone
      if (updates.company !== undefined) properties['company'] = updates.company
      if (updates.title !== undefined) properties['jobtitle'] = updates.title

      // Add custom fields
      if (updates.customFields) {
        for (const [key, value] of Object.entries(updates.customFields)) {
          if (value !== undefined && value !== null) {
            properties[key] = String(value)
          }
        }
      }

      try {
        const response = await fetch(`${baseUrl}/objects/contacts/${contactId}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ properties }),
        })

        if (!response.ok) {
          const errorData = (await response.json().catch(() => ({}))) as HubSpotErrorResponse
          throw new Error(errorData.message || `HTTP ${response.status}`)
        }

        const data = (await response.json()) as HubSpotContact
        return mapContactFromHubSpot(data)
      } catch (error) {
        throw new Error(
          `Failed to update contact: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async listContacts(options?: ContactListOptions): Promise<PaginatedResult<CRMContactData>> {
      refuseOptions('hubspot.listContacts', options, ['ownerId', 'company', 'offset'])
      const params = new URLSearchParams({
        limit: String(options?.limit || 100),
      })

      if (options?.cursor) {
        params.set('after', options.cursor)
      }

      try {
        const response = await fetch(`${baseUrl}/objects/contacts?${params}`, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
        })

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }

        const data = (await response.json()) as HubSpotListResponse<HubSpotContact>
        return {
          items: (data.results || []).map(mapContactFromHubSpot),
          ...(data.total != null && { total: data.total }),
          hasMore: !!data.paging?.next,
          ...(data.paging?.next?.after != null && { nextCursor: data.paging.next.after }),
        }
      } catch (error) {
        throw new Error(
          `Failed to list contacts: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async searchContacts(query: string): Promise<CRMContactData[]> {
      try {
        const response = await fetch(`${baseUrl}/objects/contacts/search`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            filterGroups: [
              {
                filters: [
                  {
                    propertyName: 'email',
                    operator: 'CONTAINS_TOKEN',
                    value: query,
                  },
                  {
                    propertyName: 'firstname',
                    operator: 'CONTAINS_TOKEN',
                    value: query,
                  },
                  {
                    propertyName: 'lastname',
                    operator: 'CONTAINS_TOKEN',
                    value: query,
                  },
                ],
              },
            ],
            limit: 100,
          }),
        })

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }

        const data = (await response.json()) as HubSpotListResponse<HubSpotContact>
        return (data.results || []).map(mapContactFromHubSpot)
      } catch (error) {
        throw new Error(
          `Failed to search contacts: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async createDeal(deal: CreateDealOptions): Promise<DealData> {
      const properties: Record<string, string> = {
        dealname: deal.name,
        dealstage: deal.stage,
      }

      if (deal.value !== undefined) properties['amount'] = String(deal.value)
      if (deal.currency) properties['deal_currency_code'] = deal.currency
      if (deal.closeDate) properties['closedate'] = deal.closeDate.toISOString()
      if (deal.probability !== undefined)
        properties['hs_deal_stage_probability'] = String(deal.probability)

      try {
        const response = await fetch(`${baseUrl}/objects/deals`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ properties }),
        })

        if (!response.ok) {
          const errorData = (await response.json().catch(() => ({}))) as HubSpotErrorResponse
          throw new Error(errorData.message || `HTTP ${response.status}`)
        }

        const data = (await response.json()) as HubSpotDeal
        const dealData = mapDealFromHubSpot(data)

        // Associate with contact if specified
        if (deal.contactId) {
          await associateDealWithContact(dealData.id, deal.contactId)
        }

        // Associate with company if specified
        if (deal.companyId) {
          await associateDealWithCompany(dealData.id, deal.companyId)
        }

        return dealData
      } catch (error) {
        throw new Error(
          `Failed to create deal: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async getDeal(dealId: string): Promise<DealData | null> {
      try {
        const response = await fetch(`${baseUrl}/objects/deals/${dealId}`, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
        })

        if (response.status === 404) {
          return null
        }

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }

        const data = (await response.json()) as HubSpotDeal
        return mapDealFromHubSpot(data)
      } catch (error) {
        throw new Error(
          `Failed to get deal: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async updateDeal(dealId: string, updates: Partial<CreateDealOptions>): Promise<DealData> {
      refuseOptions('hubspot.updateDeal', updates, ['contactId', 'companyId'])
      const properties: Record<string, string> = {}

      if (updates.name !== undefined) properties['dealname'] = updates.name
      if (updates.stage !== undefined) properties['dealstage'] = updates.stage
      if (updates.value !== undefined) properties['amount'] = String(updates.value)
      if (updates.currency !== undefined) properties['deal_currency_code'] = updates.currency
      if (updates.closeDate !== undefined) properties['closedate'] = updates.closeDate.toISOString()
      if (updates.probability !== undefined)
        properties['hs_deal_stage_probability'] = String(updates.probability)

      try {
        const response = await fetch(`${baseUrl}/objects/deals/${dealId}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ properties }),
        })

        if (!response.ok) {
          const errorData = (await response.json().catch(() => ({}))) as HubSpotErrorResponse
          throw new Error(errorData.message || `HTTP ${response.status}`)
        }

        const data = (await response.json()) as HubSpotDeal
        return mapDealFromHubSpot(data)
      } catch (error) {
        throw new Error(
          `Failed to update deal: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    async listDeals(options?: DealListOptions): Promise<PaginatedResult<DealData>> {
      refuseOptions('hubspot.listDeals', options, [
        'stage',
        'ownerId',
        'minValue',
        'maxValue',
        'offset',
      ])
      const params = new URLSearchParams({
        limit: String(options?.limit || 100),
      })

      if (options?.cursor) {
        params.set('after', options.cursor)
      }

      try {
        const response = await fetch(`${baseUrl}/objects/deals?${params}`, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
        })

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }

        const data = (await response.json()) as HubSpotListResponse<HubSpotDeal>
        return {
          items: (data.results || []).map(mapDealFromHubSpot),
          ...(data.total != null && { total: data.total }),
          hasMore: !!data.paging?.next,
          ...(data.paging?.next?.after != null && { nextCursor: data.paging.next.after }),
        }
      } catch (error) {
        throw new Error(
          `Failed to list deals: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    /**
     * Log an activity of a contact. HubSpot requires a `dueDate` for a task. A note has no subject at
     * HubSpot, so it is the first line of the text.
     */
    async logActivity(
      contactId: string,
      activity: CreateActivityOptions
    ): Promise<CRMActivityData> {
      const { type, subject, body, dueDate } = activity
      if (!Object.hasOwn(ACTIVITIES, type ?? '')) {
        throw new Error(
          'hubspot.logActivity() needs a type: call, email, meeting, task or note. Nothing was done.'
        )
      }
      refuseOptions('hubspot.logActivity', activity, ['duration'])
      if (type === 'task') {
        if (!dueDate) {
          throw new Error('hubspot.logActivity() needs a dueDate for a task, so nothing was done.')
        }
      } else {
        refuseOptions(`hubspot.logActivity for a ${type}`, activity, ['dueDate'])
      }

      const names = ACTIVITIES[type]
      const text = names.subject ? body : [subject, body].filter(Boolean).join('\n\n')
      try {
        const logged = await requestJson<HubSpotActivity>(`${baseUrl}/objects/${names.objects}`, {
          properties: {
            // When a task is due, and when any other activity happened
            hs_timestamp: (dueDate ?? new Date()).toISOString(),
            ...(names.subject && { [names.subject]: subject }),
            ...(text && { [names.body]: text }),
          },
          associations: [
            {
              to: { id: contactId },
              types: [
                { associationCategory: 'HUBSPOT_DEFINED', associationTypeId: names.toContact },
              ],
            },
          ],
        })
        return mapActivityFromHubSpot(type, logged, contactId)
      } catch (error) {
        throw new Error(
          `Failed to log activity: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },

    /** All calls, emails, meetings, notes and tasks of a contact, one type after the other */
    async listActivities(contactId: string): Promise<CRMActivityData[]> {
      try {
        const activities: CRMActivityData[] = []
        for (const type of Object.keys(ACTIVITIES) as ActivityType[]) {
          activities.push(...(await activitiesOf(type, contactId)))
        }
        return activities
      } catch (error) {
        throw new Error(
          `Failed to list activities: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      }
    },
  }
}

/**
 * HubSpot provider definition
 */
export const hubspotProvider = defineProvider(hubspotInfo, async (config) =>
  createHubSpotProvider(config)
)
