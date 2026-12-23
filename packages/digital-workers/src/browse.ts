/**
 * Browser automation for digital workers: the types, and functions that are not supported yet
 *
 * @module
 */

// ============================================================================
// Types
// ============================================================================

/**
 * Viewport dimensions for browser automation
 */
export interface Viewport {
  width: number
  height: number
}

/**
 * Options for browser automation
 */
export interface BrowseOptions {
  /** URL to navigate to */
  url: string
  /** Task or goal to accomplish in the browser */
  task: string
  /** Maximum time to wait for task completion (ms) */
  timeout?: number
  /** @deprecated Has no effect: `browse()` starts no browser itself. */
  headless?: boolean
  /** Browser viewport dimensions */
  viewport?: Viewport
  /** Additional context for the task */
  context?: Record<string, unknown>
  /** Wait for specific selector before starting */
  waitFor?: string
  /** @deprecated Has no effect: `browse()` starts no browser itself. */
  cookies?: Array<{ name: string; value: string; domain?: string }>
  /** @deprecated Has no effect: `browse()` starts no browser itself. */
  userAgent?: string
  /** Enable human fallback for complex interactions */
  humanFallback?: boolean
  /** @deprecated Has no effect: `browse()` always uses the AI. */
  worker?: string
}

/**
 * Browser action types
 */
export type BrowseActionType =
  | 'navigate'
  | 'click'
  | 'type'
  | 'scroll'
  | 'wait'
  | 'screenshot'
  | 'extract'

/**
 * Individual browser action record
 */
export interface BrowseAction {
  /** Type of action performed */
  type: BrowseActionType
  /** Target selector or URL */
  target?: string
  /** Value used in the action (text typed, scroll amount, etc.) */
  value?: string
  /** Timestamp when action was performed */
  timestamp?: Date
  /** Whether action succeeded */
  success?: boolean
  /** Error message if action failed */
  error?: string
}

/**
 * Result of browser automation
 */
export interface BrowseResult {
  /** Whether the overall task succeeded */
  success: boolean
  /** Extracted data or task result */
  data?: unknown
  /** Screenshot as base64 string (if requested) */
  screenshot?: string
  /** List of actions performed */
  actions: BrowseAction[]
  /** Error message if task failed */
  error?: string
  /** Duration of task execution (ms) */
  duration?: number
  /** Final URL after navigation */
  finalUrl?: string
  /** Page title */
  title?: string
  /** Worker that executed the task */
  executedBy?: string
}

/**
 * Options for click action
 */
export interface ClickOptions {
  /** Wait for navigation after click */
  waitForNavigation?: boolean
  /** Click position offset from element center */
  offset?: { x: number; y: number }
  /** Number of clicks */
  clickCount?: number
  /** Mouse button */
  button?: 'left' | 'right' | 'middle'
}

/**
 * Options for type action
 */
export interface TypeOptions {
  /** Clear existing text before typing */
  clear?: boolean
  /** Delay between keystrokes (ms) */
  delay?: number
  /** Press Enter after typing */
  pressEnter?: boolean
}

/**
 * Options for scroll action
 */
export interface ScrollOptions {
  /** Scroll direction */
  direction: 'up' | 'down' | 'left' | 'right'
  /** Amount to scroll in pixels */
  amount?: number
  /** Scroll to specific element */
  toElement?: string
  /** Scroll smoothly */
  smooth?: boolean
}

/**
 * Options for screenshot action
 */
export interface ScreenshotOptions {
  /** Capture full page or viewport only */
  fullPage?: boolean
  /** Specific element to capture */
  selector?: string
  /** Image format */
  format?: 'png' | 'jpeg' | 'webp'
  /** Image quality (0-100) for jpeg/webp */
  quality?: number
}

/**
 * Options for extract action
 */
export interface ExtractOptions {
  /** Schema describing the data to extract */
  schema?: Record<string, unknown>
  /** CSS selector to scope extraction */
  selector?: string
  /** Extract multiple items */
  multiple?: boolean
  /** Include raw HTML */
  includeHtml?: boolean
}

// ============================================================================
// Main Browse Function
// ============================================================================

/**
 * Not supported: always rejects, because nothing here can open a page. Without a browser, a
 * language model would invent the page and what it did there.
 *
 * Use a browser library such as Playwright or Stagehand in your own code, or give the task to a
 * worker that has a browser with `do(worker, task)`.
 */
export async function browse(
  _url: string,
  _task: string,
  _options: Partial<BrowseOptions> = {}
): Promise<BrowseResult> {
  throw new Error(
    'browse() is not supported, because it has no browser, so nothing was opened. Use a browser library, or do(worker, task) with a worker that has a browser.'
  )
}

// ============================================================================
// Helper Methods. They reject too, because they all call browse().
// ============================================================================

/**
 * Click an element on a page
 *
 * @param url - URL of the page
 * @param selector - CSS selector of the element to click
 * @param options - Click options
 * @returns Promise resolving to browse result
 *
 * @example
 * ```ts
 * const result = await browse.click('https://example.com', '#submit-button')
 * ```
 */
browse.click = async (
  url: string,
  selector: string,
  options: ClickOptions = {}
): Promise<BrowseResult> => {
  const { waitForNavigation = false, clickCount = 1 } = options

  return browse(url, `Click the element matching selector "${selector}"`, {
    context: {
      action: 'click',
      selector,
      waitForNavigation,
      clickCount,
    },
  })
}

/**
 * Type text into an input element
 *
 * @param url - URL of the page
 * @param selector - CSS selector of the input element
 * @param text - Text to type
 * @param options - Type options
 * @returns Promise resolving to browse result
 *
 * @example
 * ```ts
 * const result = await browse.type('https://example.com', '#search-input', 'hello world')
 * ```
 */
browse.type = async (
  url: string,
  selector: string,
  text: string,
  options: TypeOptions = {}
): Promise<BrowseResult> => {
  const { clear = false, delay = 0, pressEnter = false } = options

  return browse(url, `Type "${text}" into the element matching selector "${selector}"`, {
    context: {
      action: 'type',
      selector,
      text,
      clear,
      delay,
      pressEnter,
    },
  })
}

/**
 * Scroll the page
 *
 * @param url - URL of the page
 * @param direction - Scroll direction
 * @param amount - Amount to scroll in pixels (default: 500)
 * @param options - Additional scroll options
 * @returns Promise resolving to browse result
 *
 * @example
 * ```ts
 * const result = await browse.scroll('https://example.com', 'down', 500)
 * ```
 */
browse.scroll = async (
  url: string,
  direction: 'up' | 'down' | 'left' | 'right',
  amount: number = 500,
  options: Partial<ScrollOptions> = {}
): Promise<BrowseResult> => {
  const { toElement, smooth = true } = options

  return browse(url, `Scroll ${direction} by ${amount} pixels`, {
    context: {
      action: 'scroll',
      direction,
      amount,
      toElement,
      smooth,
    },
  })
}

/**
 * Take a screenshot of the page
 *
 * @param url - URL of the page
 * @param options - Screenshot options
 * @returns Promise resolving to browse result with screenshot
 *
 * @example
 * ```ts
 * const result = await browse.screenshot('https://example.com')
 * if (result.screenshot) {
 *   // Save or process the base64 screenshot
 * }
 * ```
 */
browse.screenshot = async (url: string, options: ScreenshotOptions = {}): Promise<BrowseResult> => {
  const { fullPage = false, selector, format = 'png', quality } = options

  return browse(url, 'Take a screenshot of the page', {
    context: {
      action: 'screenshot',
      fullPage,
      selector,
      format,
      quality,
    },
  })
}

/**
 * Extract structured data from a page
 *
 * @param url - URL of the page
 * @param schema - Schema describing the data to extract
 * @param options - Extract options
 * @returns Promise resolving to browse result with extracted data
 *
 * @example
 * ```ts
 * const result = await browse.extract('https://example.com/products', {
 *   products: [{
 *     name: 'Product name',
 *     price: 'Product price as number',
 *     description: 'Product description',
 *   }],
 * })
 *
 * if (result.success) {
 *   console.log('Products:', result.data)
 * }
 * ```
 */
browse.extract = async (
  url: string,
  schema: Record<string, unknown>,
  options: ExtractOptions = {}
): Promise<BrowseResult> => {
  const { selector, multiple = false, includeHtml = false } = options

  return browse(url, 'Extract structured data from the page according to the schema', {
    context: {
      action: 'extract',
      schema,
      selector,
      multiple,
      includeHtml,
    },
  })
}

/**
 * Wait for an element to appear on the page
 *
 * @param url - URL of the page
 * @param selector - CSS selector to wait for
 * @param timeout - Maximum time to wait (ms)
 * @returns Promise resolving to browse result
 *
 * @example
 * ```ts
 * const result = await browse.waitFor('https://example.com', '.loaded-content', 5000)
 * ```
 */
browse.waitFor = async (
  url: string,
  selector: string,
  timeout: number = 30000
): Promise<BrowseResult> => {
  return browse(url, `Wait for element matching selector "${selector}" to appear`, {
    waitFor: selector,
    timeout,
  })
}

/**
 * Fill out a form with multiple fields
 *
 * @param url - URL of the page with the form
 * @param formData - Object mapping selectors to values
 * @param submitSelector - Optional selector for the submit button
 * @returns Promise resolving to browse result
 *
 * @example
 * ```ts
 * const result = await browse.fill('https://example.com/contact', {
 *   '#name': 'John Doe',
 *   '#email': 'john@example.com',
 *   '#message': 'Hello!',
 * }, '#submit')
 * ```
 */
browse.fill = async (
  url: string,
  formData: Record<string, string>,
  submitSelector?: string
): Promise<BrowseResult> => {
  return browse(url, 'Fill out the form with the provided data and submit if requested', {
    context: {
      action: 'fill',
      formData,
      submitSelector,
    },
  })
}

/**
 * Navigate through multiple pages
 *
 * @param urls - Array of URLs to visit
 * @param taskPerPage - Task to perform on each page
 * @returns Promise resolving to array of browse results
 *
 * @example
 * ```ts
 * const results = await browse.crawl(
 *   ['https://example.com/page1', 'https://example.com/page2'],
 *   'Extract the page title'
 * )
 * ```
 */
browse.crawl = async (urls: string[], taskPerPage: string): Promise<BrowseResult[]> => {
  return Promise.all(urls.map((url) => browse(url, taskPerPage)))
}

// Export as default as well
export default browse
