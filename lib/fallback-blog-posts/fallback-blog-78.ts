import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-78",
  slug: "browser-native-nifti-mgh-codecs-and-off-thread-roi-analytics",
  title:
    "Browser-native NIfTI and MGH volume codecs with off-thread ROI analytics",
  dek: "How I decode NIfTI-1 and FreeSurfer MGH/MGZ scans in pure TypeScript with a 160 MB streaming gunzip ceiling, two-pass normalization, 4x4 affine validation, 2D Marching Squares, and a supersession-safe Web Worker.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, nifti, freesurfer, mgz, binary-parsing, dataview, compression-streams, web-workers, marching-squares, roi-analytics",
  published: true,
  reading_time_minutes: 11,
  hero_image_url: null,
  created_at: new Date("2026-12-22T12:00:00.000Z"),
  updated_at: new Date("2026-12-22T12:00:00.000Z"),
  body: `
<p>Most browser neuroimaging demos cheat in one of two ways. Either they ask a backend server to resample a 3D MRI scan into a stack of JPEGs before the tab sees a single byte, or they pull in a multi-megabyte WebAssembly bundle just to read a 348-byte binary header. Both shortcuts fall apart the moment you want local-first inspection where a user drops a <code>.nii.gz</code> or <code>.mgz</code> file into the browser, validates an external segmentation overlay against the scan's spatial affine matrix, runs 3D region growing from a clicked seed voxel, and exports an edited mask back to disk without uploading a single byte.</p>
<p>In an earlier post, <a href="/blog/worker-marching-cubes-and-webgl-context-loss-recovery">Off-thread Marching Cubes and automated WebGL context loss recovery in the browser</a>, I walked through the 3D surface rendering half of this pipeline: extracting cortical isosurfaces in <code>marching-cubes.ts</code> and rebuilding Three.js renderers after GPU context resets. This post covers the other half of the stack that sits before and beside the 3D renderer: pure-TypeScript NIfTI-1 and FreeSurfer MGH/MGZ binary codecs, defensive streaming decompression, memory-bounded two-pass normalization, 4x4 affine alignment checks, mask export, and off-thread 2D and 3D ROI analytics.</p>

<h2>Blocking gzip bombs before touching a header</h2>
<p>Medical volume files almost always arrive compressed as <code>.nii.gz</code> or <code>.mgz</code>. A naive browser loader pipes the file through a decompressor, waits for the full array to finish, and only then checks the dimensions. That order of operations leaves the tab wide open to a crafted gzip bomb or a corrupt 4D time-series file that expands into gigabytes of zeros and kills the renderer process.</p>
<p>In <code>lib/neuro/internal/nifti-codec.ts</code>, every incoming buffer first checks the two-byte gzip magic header (<code>0x1f</code>, <code>0x8b</code>). When compressed, <code>gunzipBytes</code> streams the bytes through the browser's built-in <code>DecompressionStream("gzip")</code> API from the <a href="https://compression.spec.whatwg.org/">WHATWG Compression Standard</a> and enforces a hard <code>160 MB</code> ceiling (<code>MAX_DECOMPRESSED_VOLUME_BYTES = 160 * 1024 * 1024</code>), enough to fit a full <code>256^3</code> <code>float64</code> volume plus header:</p>

<pre><code class="language-ts">// lib/neuro/internal/nifti-codec.ts (lines 29, 81-131)
export const MAX_DECOMPRESSED_VOLUME_BYTES = 160 * 1024 * 1024;

export async function gunzipBytes(
  compressed: Uint8Array,
  maxBytes = MAX_DECOMPRESSED_VOLUME_BYTES
): Promise&lt;NeuroCodecResult&lt;Uint8Array&gt;&gt; {
  if (typeof globalThis.DecompressionStream === "undefined") {
    return {
      ok: false,
      code: "DECOMPRESSION_FAILED",
      message: "Browser DecompressionStream API is unavailable.",
    };
  }

  const ds = new globalThis.DecompressionStream("gzip");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const writePromise = writer
    .write(copy)
    .then(() =&gt; writer.close())
    .catch(() =&gt; undefined);

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      totalLength += value.byteLength;
      if (totalLength &gt; maxBytes) {
        await reader.cancel();
        return {
          ok: false,
          code: "UNSUPPORTED_DIMENSIONS",
          message: \`Decompressed scan exceeds the \${(maxBytes / (1024 * 1024)).toFixed(0)} MB safety ceiling.\`,
        };
      }
      chunks.push(value);
    }
  }

  await writePromise;
  const output = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, data: output };
}</code></pre>

<p>Two small details matter in practice. First, writing and reading run concurrently so backpressure cannot deadlock the stream when the decompressed payload exceeds the browser's internal queue high-water mark, and the writer's rejection is caught so canceling the reader mid-stream does not trigger an unhandled promise rejection. Second, the error envelope returns typed <code>NeuroCodecErrorCode</code> discriminants (<code>EMPTY_PAYLOAD</code>, <code>DECOMPRESSION_FAILED</code>, <code>INVALID_HEADER</code>, <code>UNSUPPORTED_DATATYPE</code>, <code>UNSUPPORTED_DIMENSIONS</code>, <code>TRUNCATED_PAYLOAD</code>, and <code>ALIGNMENT_MISMATCH</code>) rather than throwing untyped exceptions across UI boundaries.</p>

<h2>Pure-TypeScript NIfTI-1 and FreeSurfer MGH binary parsers</h2>
<p>Once raw bytes are in memory, <code>parseHeaderAuto</code> dispatches to either <code>parseNifti1Header</code> or <code>parseMghHeader</code> using both filename hints and binary magic checks. Every multi-byte field is read through a <a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/DataView"><code>DataView</code></a> rather than typed-array views over raw buffers, because NIfTI files can be either little-endian or big-endian, FreeSurfer MGH headers are always big-endian, and a <code>vox_offset</code> or 284-byte MGH offset is not guaranteed to satisfy 8-byte alignment for <code>Float64Array</code>.</p>

<h3>NIfTI-1: endianness detection, 8 datatypes, and sform over qform</h3>
<p>The <a href="https://nifti.nimh.nih.gov/nifti-1/">NIMH NIfTI-1 Data Format</a> defines a fixed 348-byte header followed by at least 4 extension bytes, putting the default voxel payload at offset 352. In <code>parseNifti1Header</code>, endianness detection comes straight from byte 0: read <code>sizeof_hdr</code> as a little-endian <code>int32</code> and as a big-endian <code>int32</code>, then verify that one of them equals <code>348</code>. From that point on, every subsequent <code>DataView</code> call passes that <code>littleEndian</code> boolean.</p>
<p>Dimensions live at bytes 42, 44, and 46 as <code>int16</code> values, validated against <code>1..256</code> (<code>MAX_NATIVE_VOLUME_DIM = 256</code>). Byte 70 holds the NIfTI datatype code, mapped in <code>resolveNiftiDatatypeReader</code> across 8 scalar formats: <code>DT_UINT8</code> (2), <code>DT_INT8</code> (256), <code>DT_INT16</code> (4), <code>DT_UINT16</code> (512), <code>DT_INT32</code> (8), <code>DT_UINT32</code> (768), <code>DT_FLOAT32</code> (16), and <code>DT_FLOAT64</code> (64). Voxel spacing comes from <code>pixdim[1..3]</code> at bytes 80, 84, and 88, while <code>pixdim[0]</code> at byte 76 carries <code>qfac</code> (<code>-1</code> or <code>1</code>). Byte 108 stores <code>vox_offset</code> as a <code>float32</code>, floored when at least 348 and defaulting to <code>352</code> (<code>NIFTI1_MIN_VOX_OFFSET</code>), and the parser rejects truncated payloads before reading a single voxel. Bytes 112 and 116 provide <code>scl_slope</code> and <code>scl_inter</code> for linear intensity scaling, falling back to slope <code>1</code> and intercept <code>0</code> whenever <code>scl_slope</code> is zero or non-finite.</p>
<p>Spatial orientation is where NIfTI implementations most often drift. A NIfTI-1 header can carry two transforms: a 12-float general affine in <code>srow_x</code>, <code>srow_y</code>, and <code>srow_z</code> (bytes 280 to 327, active when <code>sform_code &gt; 0</code> at byte 254), and a quaternion rotation plus translation in <code>quatern_b/c/d</code> and <code>qoffset_x/y/z</code> (bytes 256 to 276, active when <code>qform_code &gt; 0</code> at byte 252). In <code>parseNifti1Header</code>, <code>sform_code &gt; 0</code> always wins because it represents arbitrary shears and coregistrations directly. When only <code>qform_code &gt; 0</code> is present, <code>buildQuaternionAffine</code> reconstructs the scalar component <code>a = Math.sqrt(Math.max(0, 1 - (b*b + c*c + d*d)))</code>, multiplies the 3x3 rotation columns by <code>(spacing.x, spacing.y, spacing.z * qfac)</code>, and writes the translation offsets into column 3. If neither code is positive, the parser falls back to <code>createDefaultAffine(dimensions, spacing)</code>.</p>

<h3>FreeSurfer MGH/MGZ: 284-byte big-endian headers and RAS origin math</h3>
<p>FreeSurfer stores volumetric outputs in its own binary layout documented on the <a href="https://surfer.nmr.mgh.harvard.edu/fswiki/FsTutorial/MghFormat">FreeSurfer MGH/MGZ format specification</a>. Every field in the 284-byte header is strictly big-endian, so every <code>DataView</code> read passes <code>false</code>. Byte 0 holds <code>version</code> (must equal <code>1</code>), followed by <code>int32</code> fields for <code>width</code> (4), <code>height</code> (8), <code>depth</code> (12), <code>nframes</code> (16, must be at least 1), and <code>mriType</code> (20). The codec supports the 4 FreeSurfer voxel types: <code>MRI_UCHAR</code> (0, 1 byte), <code>MRI_INT</code> (1, 4 bytes), <code>MRI_FLOAT</code> (3, 4 bytes), and <code>MRI_SHORT</code> (4, 2 bytes).</p>
<p>Unlike NIfTI's corner-indexed translation vector, FreeSurfer stores direction cosines (<code>xr..zs</code> at bytes 42 to 74) alongside the world RAS coordinate of the volume center (<code>cr</code>, <code>ca</code>, <code>cs</code> at bytes 78 to 86) whenever <code>goodRasFlag === 1</code> at byte 28. Converting that center-referenced representation into a standard voxel-to-world 4x4 affine requires subtracting half the extent along each rotated axis:</p>

<pre><code class="language-ts">// lib/neuro/internal/nifti-codec.ts (lines 550-564)
const m00 = xr * spacing.x;
const m01 = yr * spacing.y;
const m02 = zr * spacing.z;
const m03 = cr - (m00 * width + m01 * height + m02 * depth) / 2;

const m10 = xa * spacing.x;
const m11 = ya * spacing.y;
const m12 = za * spacing.z;
const m13 = ca - (m10 * width + m11 * height + m12 * depth) / 2;

const m20 = xs * spacing.x;
const m21 = ys * spacing.y;
const m22 = zs * spacing.z;
const m23 = cs - (m20 * width + m21 * height + m22 * depth) / 2;</code></pre>

<p>Getting that origin formula right is what lets a FreeSurfer <code>.mgz</code> volume and an external NIfTI-1 <code>.nii.gz</code> segmentation mask share the exact same 4x4 affine validator downstream without format-specific hacks.</p>

<h2>Two-pass streaming normalization, alignment checks, and mask export</h2>
<p>A <code>256 x 256 x 256</code> scan holds 16,777,216 voxels. If you decode every raw voxel into an intermediate <code>Float64Array</code> to find the intensity range before normalizing to <code>Uint8Array</code> for 2D slice rendering and 3D overlays, that temporary array alone allocates 134 MB of heap on top of the decompressed input bytes. On a mobile browser or a memory-constrained laptop tab, that transient spike is enough to trigger an out-of-memory crash.</p>
<p>In <code>decodeNeuroVolumeBytes</code> (<code>lib/neuro/internal/nifti-codec.ts</code>, lines 690 to 780), I avoid that allocation completely by running two linear passes directly over the <code>DataView</code>:</p>

<pre><code class="language-ts">// lib/neuro/internal/nifti-codec.ts (lines 691-742)
let minVal = Infinity;
let maxVal = -Infinity;
const { dataOffset, bytesPerVoxel, sclSlope, sclInter, readRawScalar } = meta;

for (let i = 0; i &lt; totalVoxels; i++) {
  const raw = readRawScalar(view, dataOffset + i * bytesPerVoxel);
  const scaled = raw * sclSlope + sclInter;
  if (Number.isFinite(scaled)) {
    if (scaled &lt; minVal) minVal = scaled;
    if (scaled &gt; maxVal) maxVal = scaled;
  }
}

const rawT1 = new Uint8Array(totalVoxels);
const fgBins = new Uint32Array(256);
let fgCount = 0;
const preserveDirectUint8 =
  bytesPerVoxel === 1 &amp;&amp;
  sclSlope === 1 &amp;&amp;
  sclInter === 0 &amp;&amp;
  minVal &gt;= 0 &amp;&amp;
  maxVal &lt;= 255;
const range = maxVal - minVal;

for (let i = 0; i &lt; totalVoxels; i++) {
  const raw = readRawScalar(view, dataOffset + i * bytesPerVoxel);
  const scaled = raw * sclSlope + sclInter;
  let u8 = 0;
  if (Number.isFinite(scaled)) {
    if (preserveDirectUint8) {
      u8 = Math.round(scaled);
    } else if (range &gt; 1e-6) {
      u8 = Math.round(((scaled - minVal) / range) * 255);
    } else if (scaled &gt; 0) {
      u8 = 128;
    }
  }
  rawT1[i] = u8 &lt; 0 ? 0 : u8 &gt; 255 ? 255 : u8;
  if (rawT1[i] &gt;= 15) {
    fgBins[rawT1[i]]++;
    fgCount++;
  }
}</code></pre>

<p>Pass 1 scans <code>minVal</code> and <code>maxVal</code> in place with zero heap allocation. Pass 2 writes the 16.7 MB <code>rawT1</code> <code>Uint8Array</code> directly, taking a <code>preserveDirectUint8</code> fast path for unscaled 8-bit inputs so exact byte intensities survive unchanged, and builds a 256-bin foreground histogram (<code>u8 &gt;= 15</code>) in the same loop. Immediately afterward, the codec derives adaptive <code>brainThreshold</code> (15th percentile, clamped to <code>18..85</code>) and <code>wmThreshold</code> (68th percentile, clamped to <code>brainThreshold + 15..220</code>) to seed initial <code>brainmask</code>, <code>wmMask</code>, and tissue <code>labels</code> arrays.</p>

<h3>4x4 affine alignment validation for overlay masks</h3>
<p>Loading a segmentation mask onto the wrong scan is one of the easiest ways to mislead a reviewer, because two volumes can share identical voxel dimensions while sitting in different physical orientations or origins. <code>validateOverlayAlignment</code> checks three invariants in order before <code>decodeNeuroOverlayMaskBytes</code> accepts an overlay:</p>
<ol>
  <li>Exact voxel matrix match across <code>width</code>, <code>height</code>, and <code>depth</code>.</li>
  <li>Physical voxel spacing match within <code>0.02 mm</code> along X, Y, and Z.</li>
  <li>Spatial 4x4 affine agreement across the top 12 matrix entries (when the overlay supplies an explicit affine), using a <code>0.03</code> tolerance on the 3x3 rotation and scale terms and a <code>0.1</code> tolerance on the translation column (<code>i % 4 === 3</code>).</li>
</ol>
<p>If any check fails, the loader returns <code>ALIGNMENT_MISMATCH</code> with a specific diagnostic message instead of silently overlaying misaligned anatomy.</p>

<h3>Metadata-preserving NIfTI-1 mask export</h3>
<p>When a user edits a mask and exports it back out via <code>serializeMaskToNiftiGz</code> or <code>exportMaskAsNiftiGz</code> in <code>lib/neuro/nifti.ts</code>, <code>encodeMaskToNifti1Bytes</code> constructs a clean little-endian NIfTI-1 file at offset <code>352</code> with <code>datatype = 2</code> (<code>DT_UINT8</code>), <code>bitpix = 8</code>, <code>xyzt_units = 2</code> (millimeters), the <code>"n+1\0"</code> magic signature at bytes 344 to 347, and the exact source <code>dimensions</code>, <code>spacing</code>, <code>srow_x/y/z</code>, and <code>qoffset_x/y/z</code> fields copied from the active volume. Piping that buffer through <code>gzipBytes</code> (<code>CompressionStream("gzip")</code>) yields a standard <code>.nii.gz</code> file that round-trips cleanly back through our own parser and external neuroimaging tools without losing physical orientation. Alongside binary mask export, <code>buildRoiMetricsCsv</code> formats volume spacing, voxel volume, ROI region statistics, and non-zero histogram bins into escaped CSV rows.</p>

<h2>Off-thread 2D and 3D ROI analytics</h2>
<p>Decoding a volume is only useful once you can measure it interactively. All four analytical routines live in <code>lib/neuro/internal/roi-algorithms.ts</code> with zero DOM, canvas, or React imports:</p>

<table>
  <thead>
    <tr>
      <th>Routine</th>
      <th>Algorithm &amp; data structures</th>
      <th>Primary output</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><code>computeMarchingSquares</code></td>
      <td>16-case 2x2 cell lookup (<code>0..15</code>, skipping <code>0</code> and <code>15</code>, resolving saddle cases <code>5</code> and <code>10</code>) with clamped linear <code>interpolateEdge</code> (<code>1e-5</code> guard)</td>
      <td><code>VectorContourPath[]</code> with segment list and <code>M ... L ...</code> SVG path string</td>
    </tr>
    <tr>
      <td><code>runRegionGrowing</code></td>
      <td>6-connected 3D BFS from a clamped seed voxel using preallocated <code>Uint8Array</code> (<code>visited</code>, <code>roiMask</code>) and <code>Int32Array</code> (<code>queue</code>) buffers with <code>DEFAULT_ROI_INTENSITY_TOLERANCE = 15</code></td>
      <td>3D <code>roiMask</code>, intensity stats, anisotropic <code>volumeMm3</code> via <code>getVoxelVolumeMm3</code>, and axial seed-slice contour</td>
    </tr>
    <tr>
      <td><code>compute256BinHistogram</code></td>
      <td>Single-pass accumulation into a <code>Uint32Array(256)</code> with optional mask filtering</td>
      <td>256 bins, min, max, mean, stdDev, median, mode, <code>totalVoxels</code>, and <code>volumeMm3</code></td>
    </tr>
    <tr>
      <td><code>scanVolumeQAAnomalies</code></td>
      <td>Scenario defect checks plus strided axial scan (<code>z += 4</code>, <code>y += 2</code>, <code>x += 2</code>) flagging slices where over 25% of masked voxels fall below intensity 15</td>
      <td><code>QAAnomalyAlert[]</code> and measured <code>scanDurationMs</code></td>
    </tr>
  </tbody>
</table>

<p>Preallocating <code>visited = new Uint8Array(totalVoxels)</code> and <code>queue = new Int32Array(totalVoxels)</code> inside <code>runRegionGrowing</code> keeps 3D flood-fills predictable. Using a plain JavaScript array with <code>.shift()</code> turns BFS into an O(n^2) stall on large regions, whereas a fixed ring-free head and tail index pair over an <code>Int32Array</code> visits every voxel at most once in flat linear memory. Physical volume reporting multiplies <code>voxelCount</code> by <code>getVoxelVolumeMm3(spacing)</code> (<code>sx * sy * sz</code>) so a <code>0.9 x 0.9 x 1.2 mm</code> scan reports true cubic millimeters instead of assuming 1 mm isotropic cubes.</p>

<h2>Worker isolation, zero-copy transfers, and request supersession</h2>
<p>Running 3D region growing or a 256-bin histogram on a 16-million-voxel array on the UI thread stalls slice scrubbing immediately. As with the mesh worker I wrote about earlier, bundling a Web Worker in Next.js requires strict module directionality: <code>lib/neuro/roi-analytics-worker.ts</code> imports its compute routines directly from <code>./internal/roi-algorithms</code> and never imports from <code>./roi-analytics</code>. That one-way boundary prevents the webpack runtime chunk cycle tracked in <code>#853</code>, where a worker chunk pulls in the main-thread module that spawns it. Self-registration at the bottom of the worker file runs only when <code>typeof self !== "undefined"</code> and <code>typeof self.importScripts === "function"</code>, so Vitest can import and call <code>processROIWorkerRequest</code> directly in Node.</p>
<p>Every heavy buffer crosses the worker boundary using zero-copy <code>Transferable</code> objects per the <a href="https://html.spec.whatwg.org/multipage/structured-data.html#transferable-objects">WHATWG HTML Living Standard (Transferable objects)</a>. On the request side, <code>roi-analytics.ts</code> calls <code>rawT1.slice().buffer</code> (and <code>brainmask.slice().buffer</code> when needed) so transferring ownership to the worker never detaches the live volume arrays owned by the 2D slice viewer. On the response side, <code>processROIWorkerRequest</code> transfers <code>result.roiMask.buffer</code> for <code>region_grow</code> and <code>histogram.bins.buffer</code> for <code>histogram</code> back to the main thread with zero byte duplication.</p>

<h3>Per-task-family supersession, 1000 ms timeouts, and crash retirement</h3>
<p>The hardest bug in worker-backed UIs is not slow math. It is stale results arriving out of order while a user clicks rapidly across slices or drags a tolerance slider. In <code>lib/neuro/roi-analytics.ts</code> (hardened across <code>#2532</code> and <code>#3797</code>), every request increments a monotonic <code>globalSequence</code> and records it in <code>latestSequenceByTask</code> keyed by task family (<code>region_grow</code>, <code>marching_squares</code>, <code>histogram</code>, or <code>qa_scan</code>). Keeping separate latest-sequence counters per task family ensures a rapid histogram update never cancels an in-flight 3D region grow.</p>
<p>When a reply arrives, times out after <code>1000 ms</code>, or gets drained during a worker crash, the client compares <code>pending.seq &lt; latestSeq</code>. If a newer request in the same family has already been dispatched, the stale promise rejects with a typed <code>RoiRequestSupersededError</code> (carrying <code>code = "ROI_REQUEST_SUPERSEDED"</code> and matched by the <code>isRoiRequestSupersededError</code> guard) so the caller ignores it cleanly without overwriting newer state or triggering a redundant fallback:</p>

<pre><code class="language-ts">// lib/neuro/roi-analytics.ts (lines 114-141)
worker.onerror = (err) =&gt; {
  logger.warn("ROI Analytics Web Worker error:", err);
  const inFlight = [...pendingRequests.values()];
  pendingRequests.clear();
  worker.terminate();
  if (workerInstance === worker) workerInstance = null;
  for (const pending of inFlight) {
    clearTimeout(pending.timeoutId);
  }
  for (const pending of inFlight) {
    const latestSeq = latestSequenceByTask.get(pending.type) || 0;
    if (pending.seq &lt; latestSeq) {
      pending.onSuperseded();
    } else {
      pending.onWorkerFailure();
    }
  }
};</code></pre>

<p>When a worker fails via <code>onerror</code>, throws during <code>postMessage</code>, exceeds its <code>1000 ms</code> timer, or cannot be constructed at all (for example under strict CSP or in SSR), non-superseded requests settle through their synchronous main-thread counterpart in <code>./internal/roi-algorithms</code>. Retiring the crashed <code>workerInstance</code> guarantees the next user interaction spawns a fresh worker instead of piling requests onto a dead thread.</p>

<h2>43 Vitest tests locking the binary and worker contracts</h2>
<p>Binary offsets and async worker races break silently unless automated tests exercise them directly. On <code>main</code>, 43 Vitest tests across three suites guard this entire stack:</p>
<ul>
  <li><code>__tests__/neuro-nifti-mgz.test.ts</code> (6 tests) verifies anisotropic NIfTI-1 decoding, full <code>256x256x256</code> FreeSurfer <code>.mgz</code> loading at native resolution, overlay grid/spacing/affine mismatch rejection, <code>.nii.gz</code> mask export round-trips preserving exact voxels and 4x4 affines, anisotropic <code>volumeMm3</code> and CSV formatting, and structured error codes for empty, invalid, oversized (<code>&gt; 256</code>), and truncated inputs.</li>
  <li><code>__tests__/neuro-roi-analytics.test.ts</code> (7 tests) checks 2D Marching Squares SVG path generation, 3D region growing with default tolerance parity, 256-bin histograms, continuous 96-slice QA anomaly scans within timing budgets, direct <code>processROIWorkerRequest</code> and <code>handleROIWorkerMessage</code> transferable outputs, and main-thread fallback when Workers are absent.</li>
  <li><code>__tests__/neuro-roi-analytics-worker-client.test.ts</code> (30 tests) drives a deterministic <code>FakeWorker</code> through missing or CSP-blocked workers, worker error retirement and fresh respawn, <code>postMessage</code> throws, missing payload fallbacks, <code>1000 ms</code> timeout handling, out-of-order replies, and full supersession coverage across all four task families (<code>region_grow</code>, <code>marching_squares</code>, <code>histogram</code>, and <code>qa_scan</code>) including interleaved multi-family crashes and <code>isRoiRequestSupersededError</code> checks.</li>
</ul>

<h2>Trade-offs worth weighing before shipping this pattern</h2>
<p>Every choice in this codec and worker stack trades one constraint for another, and those limits are worth stating plainly:</p>
<ul>
  <li>Two-pass <code>DataView</code> normalization eliminates the 134 MB <code>Float64Array</code> heap spike on <code>256^3</code> volumes, at the cost of reading the raw voxel buffer twice and quantizing scalars down to 8-bit <code>Uint8Array</code> intensities. That is ideal for interactive structural T1 visualization, masks, and exploratory ROI tools. If you are building a quantitative PET SUV or CT Hounsfield unit workstation that requires full 32-bit float precision per voxel during measurement, keep a <code>Float32Array</code> path alongside the 8-bit display buffer.</li>
  <li>Using <code>slice().buffer</code> before posting volume buffers to the worker adds a transient copy on each request so the main thread keeps its copy for immediate 2D slice redraws. Switching to <code>SharedArrayBuffer</code> avoids that copy, at the cost of enforcing Cross-Origin-Opener-Policy and Cross-Origin-Embedder-Policy headers across every route and third-party embed.</li>
  <li>A fixed <code>1000 ms</code> worker timeout keeps the UI responsive if a worker wedges, and it works well for interactive 96-cube and moderate ROI operations. On slower mobile CPUs running a worst-case full-brain <code>256^3</code> flood-fill, a 1-second timer can trip before the worker finishes and trigger a synchronous fallback on the main thread. If your primary workload is large unmasked <code>256^3</code> fills, scale the timeout with voxel count or run progressive chunked BFS inside the worker.</li>
</ul>
<p>Writing binary format parsers and worker state machines by hand in TypeScript takes more upfront care than dropping in a black-box dependency. The payoff is a small, inspectable, zero-WASM pipeline where every byte offset, memory ceiling, affine tolerance, and cancellation race is explicit in code and verified in Vitest.</p>
`,
};
