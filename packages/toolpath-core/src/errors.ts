/**
 * The error-code contract (#611): every stable `code` the toolkit throws, emits or reports, and the
 * category each one belongs to, so a consumer maps errors to its own messages in ONE place.
 *
 * Classification reads the explicit string `code` only, never the error's class: one class
 * (`ContainerError`, say) carries bad options, unsupported methods, encryption, damage and size limits
 * alike. A code this table doesn't know is a `'fault'`.
 *
 * **Open union.** `ErrorCategory` and the code list may grow in a minor release. Keep a default branch
 * when you switch on a category or a code.
 *
 * Parse *warnings* are a separate, already-structured channel (`{ code, message, severity }` on
 * `ParseResult.warnings`); they are not errors and are not listed here.
 */

/**
 * What kind of failure an error code is, for choosing the sentence to show:
 * - `'empty'` — the input holds nothing to show.
 * - `'damaged'` — the input is corrupt, truncated or not the format it claims.
 * - `'unsupported'` — a valid input using a feature or variant the toolkit doesn't read.
 * - `'encrypted'` — the input is encrypted or password-protected.
 * - `'too-large'` — the input exceeds a configured size or count limit.
 * - `'memory-budget'` — the working-memory budget ran out (usually a partial result, not a refusal).
 * - `'cancelled'` — the caller cancelled.
 * - `'fault'` — anything else: bad options, protocol, busy, disposed, internal errors, worker crashes,
 *   renderer failures, and every code this table doesn't know.
 *
 * May grow in a minor release.
 */
export type ErrorCategory =
  | 'empty'
  | 'damaged'
  | 'unsupported'
  | 'encrypted'
  | 'too-large'
  | 'memory-budget'
  | 'cancelled'
  | 'fault';

/** Every stable error code, with its category. May grow in a minor release. */
export const ERROR_CODE_CATEGORY = Object.freeze({
  // ─── empty ───
  E_MODEL_EMPTY: 'empty',

  // ─── damaged ───
  E_BGCODE_CHECKSUM: 'damaged',
  E_BGCODE_CRC: 'damaged',
  E_BGCODE_INFLATE: 'damaged',
  E_BGCODE_MAGIC: 'damaged',
  E_BGCODE_MEATPACK: 'damaged',
  E_BGCODE_SIZE: 'damaged',
  E_BGCODE_TRUNCATED: 'damaged',
  E_CONTAINER_CRC: 'damaged',
  E_CONTAINER_DUPLICATE: 'damaged',
  E_CONTAINER_FORMAT: 'damaged',
  E_CONTAINER_HEADER_MISMATCH: 'damaged',
  E_CONTAINER_INFLATE: 'damaged',
  E_MODEL_CYCLE: 'damaged',
  E_MODEL_PARSE: 'damaged',

  // ─── unsupported ───
  E_BGCODE_UNSUPPORTED_COMPRESSION: 'unsupported',
  E_BGCODE_UNSUPPORTED_ENCODING: 'unsupported',
  E_BGCODE_VERSION: 'unsupported',
  E_CONTAINER_METHOD: 'unsupported',
  /**
   * Ambiguous today: a 3MF that is a model project (no sliced G-code yet) and an archive that simply has
   * no G-code payload both report it. Treat it as "not a sliced file this viewer reads".
   */
  E_CONTAINER_NO_PAYLOAD: 'unsupported',
  E_CONTAINER_ZIP64: 'unsupported',
  E_MODEL_UNSUPPORTED_KIND: 'unsupported',

  // ─── encrypted ───
  E_CONTAINER_ENCRYPTED: 'encrypted',

  // ─── too-large ───
  E_BGCODE_BOMB: 'too-large',
  E_CONTAINER_LIMIT_ENTRIES: 'too-large',
  E_CONTAINER_LIMIT_EXPANDED: 'too-large',
  E_CONTAINER_LIMIT_NAME: 'too-large',
  E_CONTAINER_LIMIT_TOTAL: 'too-large',
  E_LIMIT_INPUT_BYTES: 'too-large',
  /** A parse stop reason: the result up to the limit is kept, so it is not an input refusal. */
  E_LIMIT_SEGMENTS: 'too-large',
  E_MODEL_TOO_LARGE: 'too-large',
  E_MODEL_TOO_MANY_INSTANCES: 'too-large',
  E_MODEL_TOO_MANY_OBJECTS: 'too-large',
  E_MODEL_TOO_MANY_TRIANGLES: 'too-large',
  E_MODEL_TOO_MANY_VERTICES: 'too-large',

  // ─── memory-budget ───
  /** A parse stop reason (`complete: false`, usable partial IR), and `BudgetExceededError.code`. */
  E_LIMIT_BUFFER_BYTES: 'memory-budget',

  // ─── cancelled ───
  E_CANCELLED: 'cancelled',

  // ─── fault ───
  E_BGCODE_OPTION: 'fault',
  E_BUSY: 'fault',
  E_CAPTURE_UNSUPPORTED: 'fault',
  E_COLOR_MODE_UNAVAILABLE: 'fault',
  /** The worker's fallback for a container failure that carried no code of its own. */
  E_CONTAINER: 'fault',
  E_CONTAINER_OPTION: 'fault',
  E_CONTROL_REJECTED: 'fault',
  E_DISPOSED: 'fault',
  /** `renderStill` `encode`: the encoder returned no image or threw. */
  E_ENCODE_FAILED: 'fault',
  /**
   * `renderStill` `encode`: this browser cannot produce the requested image type. A fault, not an input
   * refusal: the file is fine, the environment cannot encode it.
   */
  E_ENCODE_UNSUPPORTED: 'fault',
  E_FRAME_CONTENT_UNAVAILABLE: 'fault',
  E_GEOMETRY_BUILD: 'fault',
  E_INTERNAL: 'fault',
  E_MODEL_OPTION: 'fault',
  E_MODEL_PREVIEW_DISPOSED: 'fault',
  E_MODEL_RENDERER_UNAVAILABLE: 'fault',
  /** `selectPlate` with no source kept: a byte source needs `retainSource: 'copy'` (a `File` is kept for free). */
  E_NO_RETAINED_SOURCE: 'fault',
  E_PARSE_OPTION: 'fault',
  E_POST_FAILED: 'fault',
  E_PREVIEW_BUILD: 'fault',
  E_PROTOCOL: 'fault',
  E_RENDERER_LOAD: 'fault',
  E_RENDERER_UNSUPPORTED: 'fault',
  E_UNKNOWN: 'fault',
  E_WORKER_CRASHED: 'fault',
  E_WORKER_CREATE_FAILED: 'fault',
  E_WORKER_TERMINATED: 'fault',
  /** `createInlineGeometryWorker` could not start a blob worker (no Worker/Blob, or a CSP without `worker-src blob:`). */
  E_WORKER_UNAVAILABLE: 'fault'
} as const satisfies Record<string, ErrorCategory>);

/** A stable error code the toolkit emits. May grow in a minor release. */
export type ErrorCode = keyof typeof ERROR_CODE_CATEGORY;

/** Every stable error code, sorted. */
export const ERROR_CODES: readonly ErrorCode[] = Object.freeze(
  (Object.keys(ERROR_CODE_CATEGORY) as ErrorCode[]).sort()
);

/** Categories where the input itself was refused. */
const REFUSAL_CATEGORIES: ReadonlySet<ErrorCategory> = new Set<ErrorCategory>([
  'empty',
  'damaged',
  'unsupported',
  'encrypted',
  'too-large'
]);

/** Stop reasons that end a parse with a usable partial result: never input refusals. */
const PARTIAL_RESULT_CODES: ReadonlySet<string> = new Set(['E_LIMIT_SEGMENTS', 'E_LIMIT_BUFFER_BYTES']);

/** What {@link classifyError} returns. */
export interface ErrorClassification {
  /** The error's own code, or `'E_UNKNOWN'` when it carries none. Unknown codes are passed through. */
  code: string;
  category: ErrorCategory;
  /**
   * True when the input itself was refused (empty, damaged, unsupported, encrypted, too large) and nothing
   * usable came back. False for faults, cancellation, unknown codes, and the limit stop reasons that keep
   * a partial result (`E_LIMIT_SEGMENTS`, `E_LIMIT_BUFFER_BYTES`).
   */
  inputRefusal: boolean;
}

/**
 * Classify an error by its stable `code`. Accepts a thrown error (anything with a string `code`), a
 * `PreviewError`, a parse `stopReason`, or a bare code string. Anything without a string code is
 * `{ code: 'E_UNKNOWN', category: 'fault', inputRefusal: false }`.
 */
export function classifyError(e: unknown): ErrorClassification {
  let code = 'E_UNKNOWN';
  if (typeof e === 'string') code = e;
  else if (typeof e === 'object' && e !== null && typeof (e as { code?: unknown }).code === 'string') {
    code = (e as { code: string }).code;
  }
  const category: ErrorCategory = Object.prototype.hasOwnProperty.call(ERROR_CODE_CATEGORY, code)
    ? ERROR_CODE_CATEGORY[code as ErrorCode]
    : 'fault';
  return { code, category, inputRefusal: REFUSAL_CATEGORIES.has(category) && !PARTIAL_RESULT_CODES.has(code) };
}

/**
 * A readable reason for a worker `error` event, instead of `[object Event]`. A browser `ErrorEvent` carries
 * `message` and, sometimes, `filename`/`lineno`; a cross-origin, CSP or out-of-memory failure often carries
 * neither. It never guesses a cause the event doesn't state.
 *
 * @internal Shared by the parser session and the geometry pool; not part of the supported API.
 */
export function describeWorkerError(err: unknown): string {
  if (err instanceof Error && err.message !== '') return err.message;
  if (typeof err === 'object' && err !== null) {
    const { message, filename, lineno } = err as { message?: unknown; filename?: unknown; lineno?: unknown };
    const where =
      typeof filename === 'string' && filename !== ''
        ? typeof lineno === 'number' && lineno > 0
          ? `${filename}:${lineno}`
          : filename
        : '';
    if (typeof message === 'string' && message !== '') return where !== '' ? `${message} (${where})` : message;
    if (where !== '') return `error at ${where}`;
  }
  // A string, or a value with its own toString(): its text. Never the `[object Event]` placeholder.
  if (err !== null && err !== undefined) {
    try {
      const text = String(err);
      if (text !== '' && !/^\[object [^\]]*\]$/.test(text)) return text;
    } catch {
      // unprintable (a throwing toString, a null-prototype object): no detail
    }
  }
  return 'the browser gave no detail';
}

/**
 * A structured disclosure: what a build leaves out, as a stable `code` plus its numbers, for consumers
 * that write their own (translated) sentence. Sits next to the English disclosure text, which stays.
 * Codes are kebab-case like parse warning codes; `params` keys are documented per code where emitted.
 */
export interface DisclosureRecord {
  code: string;
  params: Readonly<Record<string, number | string>>;
}
