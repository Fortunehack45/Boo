/* tslint:disable */
/* eslint-disable */

export function analyze_pixel_forensics_json(rgba: Uint8Array | number[], width: number, height: number, natural_width: number, natural_height: number, has_camera_exif: boolean): string;

export function analyze_portrait_face_json(rgba: Uint8Array | number[], width: number, height: number): string;

export function dedupe_strings_json(payload_json: string): string;

export function diff_id_sets_json(payload_json: string): string;

export function engine_info_json(): string;

export function order_comment_tree_json(nodes_json: string): string;

export function plan_cache_eviction_json(payload_json: string): string;

export function rank_feed_json(payload_json: string): string;

export function resize_rgba_bilinear(rgba: Uint8Array | number[], src_w: number, src_h: number, dst_w: number, dst_h: number): Uint8Array;

export function scan_media_metadata_json(bytes: Uint8Array | number[], kind: number, filename: string): string;

export function search_documents_json(query: string, docs_json: string, limit: number): string;

export function serialize_csv_json(payload_json: string): string;

export function tokenize_post_text_json(text: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly analyze_pixel_forensics_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => void;
    readonly analyze_portrait_face_json: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly dedupe_strings_json: (a: number, b: number, c: number) => void;
    readonly diff_id_sets_json: (a: number, b: number, c: number) => void;
    readonly engine_info_json: (a: number) => void;
    readonly order_comment_tree_json: (a: number, b: number, c: number) => void;
    readonly plan_cache_eviction_json: (a: number, b: number, c: number) => void;
    readonly rank_feed_json: (a: number, b: number, c: number) => void;
    readonly resize_rgba_bilinear: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly scan_media_metadata_json: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly search_documents_json: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly serialize_csv_json: (a: number, b: number, c: number) => void;
    readonly tokenize_post_text_json: (a: number, b: number, c: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export3: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_export4: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
