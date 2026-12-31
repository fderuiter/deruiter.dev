import type { BlogPostData } from "./types";

export const post: BlogPostData = {
  id: "fallback-blog-78",
  slug: "browser-native-nifti-mgh-codecs-and-off-thread-roi-analytics",
  title:
    "Browser-Native NIfTI and FreeSurfer MGH Codecs with Off-Thread ROI Analytics",
  dek: "How to decode NIfTI-1 and FreeSurfer MGH/MGZ MRI volumes in pure TypeScript with a 160 MB streaming gunzip ceiling, zero-spike two-pass normalization, 4x4 affine alignment validation, and supersession-safe Web Worker ROI analytics.",
  pillar: "browser-graphics-engineering",
  tags: "browser-graphics, nifti, freesurfer, mgz, binary-parsing, compression-streams, web-workers, marching-squares, roi-analytics",
  published: true,
  reading_time_minutes: 12,
  hero_image_url: null,
  created_at: new Date("2026-12-22T12:00:00.000Z"),
  updated_at: new Date("2026-12-31T06:00:00.000Z"),
  body: `
<p>Local-first neuroimaging in the browser does not require a resampling backend or a multi-megabyte WebAssembly bundle. Pure-TypeScript binary codecs backed by native streaming decompression, two-pass in-place normalization, strict 4x4 affine alignment checks, and a supersession-safe Web Worker can decode full 256-cubed MRI scans, validate segmentation overlays, run interactive 3D region growing, and export edited masks back to disk without uploading a single byte.</p>

<p>Most browser medical-imaging demos take one of two shortcuts: asking a server to resample a 3D MRI scan into a stack of JPEGs before the tab sees any data, or shipping a heavy WebAssembly binary just to parse a 348-byte header. Both shortcuts fall apart the moment a user drops a compressed NIfTI or FreeSurfer volume into a local-first workbench like <a href="/neuro">/neuro</a>, overlays an external segmentation mask, clicks a seed voxel for 3D flood-fill analytics, and expects instant feedback while keeping sensitive scan bytes strictly on device.</p>

<p>In an earlier post, <a href="/blog/worker-marching-cubes-and-webgl-context-loss-recovery">Off-Thread Marching Cubes and Automated WebGL Context Loss Recovery in the Browser</a>, I walked through the 3D surface rendering half of this pipeline: extracting cortical isosurfaces off-thread and rebuilding Three.js renderers after GPU context resets. This post covers the binary codec and measurement stack sitting right beside the 3D renderer: defensive streaming gunzip, NIfTI-1 and FreeSurfer MGH binary parsers, memory-bounded normalization, 4x4 affine validation, metadata-preserving mask export, and off-thread 2D and 3D ROI analytics.</p>

<h2>Blocking gzip bombs before touching a binary header</h2>

<p>Medical volume files almost always arrive gzip-compressed. A naive browser loader pipes the file through a decompressor, waits for the full array to finish, and only then inspects the volume dimensions. That order of operations leaves the tab exposed to a crafted gzip bomb or a corrupt 4D time-series scan that expands into gigabytes of zeros and crashes the renderer process.</p>

<p>A defensive loader inspects the two-byte gzip magic header first. When compression is present, it streams the bytes through the browser's built-in gzip decompression stream from the <a href="https://compression.spec.whatwg.org/">WHATWG Compression Standard</a> while accumulating chunk lengths against a hard 160 MB safety ceiling, which is enough to hold a full 256 by 256 by 256 64-bit float volume plus its binary header. The instant accumulated decompressed bytes cross 160 MB, the loader cancels the reader stream and returns a structured dimension error before allocating the output buffer.</p>

<p>Two practical details keep streaming decompression reliable across browsers. First, writing the compressed input and reading decompressed chunks must run concurrently so backpressure cannot deadlock the stream when the output exceeds the browser's internal queue high-water mark, and the writer promise must catch cancellation errors cleanly so aborting mid-stream never raises an unhandled rejection. Second, every codec step returns typed error codes (empty payload, decompression failure, invalid header, unsupported datatype, unsupported dimensions, truncated payload, and alignment mismatch) rather than throwing untyped exceptions across UI boundaries.</p>

<h2>Pure-TypeScript NIfTI-1 and FreeSurfer MGH binary parsers</h2>

<p>Once raw bytes are in memory, format detection combines filename hints with binary magic checks to dispatch either the NIfTI-1 or FreeSurfer MGH parser. Every multi-byte field is read through a JavaScript <a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/DataView">DataView</a> rather than typed-array views directly over the underlying buffer. That matters for two reasons: NIfTI files can be either little-endian or big-endian while FreeSurfer MGH headers are always big-endian, and voxel data offsets such as the 284-byte MGH header are not guaranteed to satisfy 8-byte alignment for 64-bit float typed arrays.</p>

<h3>NIfTI-1: dual endianness, eight scalar datatypes, and sform over qform</h3>

<p>The <a href="https://nifti.nimh.nih.gov/nifti-1/">NIMH NIfTI-1 Data Format</a> specifies a fixed 348-byte header followed by at least 4 extension bytes, placing the default voxel payload at byte offset 352. Endianness detection comes directly from byte 0: read the 32-bit header-size field as little-endian and as big-endian, and verify that one of them equals 348. Every subsequent multi-byte read uses that detected byte order.</p>

<p>Volume dimensions live at bytes 42, 44, and 46 as 16-bit integers, bounded to 1 through 256 voxels per axis to keep interactive browser budgets predictable. Byte 70 carries the scalar datatype code, covering 8 standard formats: unsigned and signed 8-bit integers, signed and unsigned 16-bit integers, signed and unsigned 32-bit integers, 32-bit floats, and 64-bit floats. Physical voxel spacing comes from bytes 80, 84, and 88, while byte 76 carries the q-factor sign (-1 or 1). Byte 108 stores the voxel data offset as a 32-bit float (floored when at least 348 and defaulting to 352), and the parser rejects truncated payloads before reading a single voxel. Bytes 112 and 116 supply linear intensity scaling slope and intercept, falling back to slope 1 and intercept 0 whenever the slope is zero or non-finite.</p>

<p>Spatial orientation is where NIfTI readers most often drift. A NIfTI-1 header can carry two transforms: a 12-float general affine matrix (active when the sform code at byte 254 is positive) and a quaternion rotation plus translation offset (active when the qform code at byte 252 is positive). Giving the general affine priority whenever its code is positive preserves arbitrary shears and coregistrations directly. When only the quaternion transform is present, the parser reconstructs the scalar quaternion term from the unit-norm constraint, scales the 3x3 rotation columns by physical voxel spacing (applying the q-factor sign to Z), and populates the translation column. When neither code is positive, the parser falls back to a centered diagonal affine derived from dimensions and spacing.</p>

<h3>FreeSurfer MGH and MGZ: 284-byte big-endian headers and RAS origin math</h3>

<p>FreeSurfer stores volumetric outputs in its own layout documented in the <a href="https://surfer.nmr.mgh.harvard.edu/fswiki/FsTutorial/MghFormat">FreeSurfer MGH/MGZ format specification</a>. Every field in the 284-byte header is strictly big-endian. Byte 0 holds the format version (which must equal 1), followed by 32-bit integers for width, height, depth, frame count (at least 1), and voxel type across the 4 FreeSurfer scalar types: 1-byte unsigned char, 2-byte short, 4-byte int, and 4-byte float.</p>

<p>Unlike NIfTI's corner-indexed translation vector, FreeSurfer stores direction cosines (bytes 42 to 74) paired with the world RAS coordinate of the volume center (bytes 78 to 86) whenever the valid-RAS flag at byte 28 is set. Converting that center-referenced geometry into a standard corner-indexed voxel-to-world 4x4 affine means scaling each direction cosine column by its axis voxel spacing and subtracting half the transformed width, height, and depth extents from the center RAS coordinates. Getting that origin conversion exact allows a FreeSurfer scan and an external NIfTI-1 segmentation mask to pass through the exact same 4x4 affine validator downstream with zero format-specific workarounds.</p>

<h2>Two-pass normalization, affine alignment checks, and mask export</h2>

<p>A 256 by 256 by 256 scan contains 16,777,216 voxels. Decoding every raw voxel into an intermediate 64-bit float array just to compute the minimum and maximum intensity before normalizing to 8-bit display bytes allocates 134 MB of transient heap on top of the decompressed input buffer. On a mobile browser or memory-constrained laptop tab, that single spike is enough to trigger an out-of-memory crash.</p>

<p>Running two linear passes directly over the binary DataView eliminates that intermediate allocation completely. Pass 1 scans scaled voxel values in place with zero heap allocation to find the finite intensity range. Pass 2 allocates only the 16.7 MB 8-bit unsigned volume buffer, takes a direct fast path for unscaled 8-bit inputs so exact byte intensities survive unchanged, normalizes wider scalar types linearly into 0 through 255, and accumulates a 256-bin foreground histogram (intensities 15 and above) inside the same loop. From that histogram, the loader derives adaptive brain and white-matter intensity thresholds (clamped 15th and 68th percentiles) to seed initial tissue overlays.</p>

<h3>4x4 affine alignment validation for external overlays</h3>

<p>Loading a segmentation mask onto the wrong scan is one of the easiest ways to mislead a reviewer, because two volumes can share identical voxel dimensions while sitting in different physical orientations or origins. Before accepting any external overlay mask, the validator enforces three checks in order:</p>

<ol>
  <li>Exact voxel matrix agreement across width, height, and depth.</li>
  <li>Physical voxel spacing agreement within 0.02 mm along X, Y, and Z.</li>
  <li>Spatial 4x4 affine agreement across the top 12 matrix entries (whenever the overlay carries an explicit affine), allowing a 0.03 tolerance on the 3x3 rotation and scale terms and a 0.1 tolerance on the translation column.</li>
</ol>

<p>If any check fails, the loader rejects the overlay with an explicit alignment-mismatch diagnostic rather than silently painting misaligned anatomy.</p>

<h3>Metadata-preserving NIfTI-1 mask export</h3>

<p>When a user edits a mask and exports it back to disk, the encoder writes a clean little-endian NIfTI-1 file at byte offset 352 with 8-bit unsigned datatype, millimeter spatial units, the standard NIfTI-1 magic signature at bytes 344 to 347, and the exact dimensions, voxel spacing, general affine rows, and quaternion offsets copied from the active volume. Compressing that buffer through the browser's native gzip compression stream yields a standard compressed NIfTI file that round-trips cleanly through both our own parser and external neuroimaging tools without losing physical orientation. Alongside binary mask export, a companion CSV builder formats voxel spacing, voxel volume, ROI region statistics, and non-zero histogram bins into escaped rows for spreadsheet review.</p>

<h2>Off-thread 2D and 3D ROI analytics</h2>

<p>Decoding a volume only becomes genuinely useful once a reviewer can measure it interactively without stalling slice scrubbing. Keeping all four analytical routines in pure, DOM-free TypeScript lets them run identically inside a Web Worker, inside a synchronous main-thread fallback, and inside Node unit suites:</p>

<table>
  <thead>
    <tr>
      <th>Analytical routine</th>
      <th>Algorithm and memory layout</th>
      <th>Primary output</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>2D Marching Squares</td>
      <td>16-case 2x2 cell lookup (skipping empty and full cells, resolving saddle ambiguities) with clamped linear edge interpolation guarded against near-zero denominators.</td>
      <td>Vector contour segment lists and ready-to-render SVG path strings.</td>
    </tr>
    <tr>
      <td>3D Region Growing</td>
      <td>6-connected 3D breadth-first search from a clamped seed voxel using preallocated 8-bit visited/mask buffers and a flat 32-bit integer queue with a default intensity tolerance of 15.</td>
      <td>3D binary ROI mask, intensity statistics, anisotropic cubic-millimeter volume, and axial seed-slice contour.</td>
    </tr>
    <tr>
      <td>256-Bin Histogram</td>
      <td>Single-pass accumulation into a 256-slot 32-bit unsigned frequency array with optional binary mask filtering.</td>
      <td>256 intensity bins, min, max, mean, standard deviation, median, mode, voxel count, and physical volume.</td>
    </tr>
    <tr>
      <td>Volume QA Anomaly Scan</td>
      <td>Scenario defect checks paired with a strided axial sweep (stepping by 4 along Z and 2 along X and Y) flagging slices where more than 25% of masked voxels drop below intensity 15.</td>
      <td>Structured anomaly alerts and measured scan duration.</td>
    </tr>
  </tbody>
</table>

<p>Preallocating flat typed arrays for visited flags and the breadth-first queue keeps 3D flood-fills predictable. Using a plain JavaScript array with shift operations turns breadth-first search into an O(n^2) stall on large regions, whereas a fixed head and tail index pair over a preallocated 32-bit integer buffer visits every voxel at most once in flat linear memory. Physical volume reporting multiplies voxel count by the product of X, Y, and Z spacing so anisotropic scans (such as 0.9 by 0.9 by 1.2 mm) report true cubic millimeters instead of assuming 1 mm isotropic cubes.</p>

<h2>Worker isolation, zero-copy transfers, and request supersession</h2>

<p>Running a 3D flood-fill or 256-bin histogram over 16 million voxels on the UI thread stalls slice scrubbing immediately. Bundling a Web Worker cleanly in Next.js requires strict one-way module imports: the worker entry point imports only the pure ROI algorithms and never imports the main-thread client that spawns it, preventing webpack runtime chunk cycles. Guarding worker self-registration behind a worker-scope check also keeps Node tests able to invoke the worker's message processor directly without spinning up a browser.</p>

<p>Every heavy buffer crosses the worker boundary using zero-copy Transferable objects per the <a href="https://html.spec.whatwg.org/multipage/structured-data.html#transferable-objects">WHATWG HTML Living Standard (Transferable objects)</a>. On the request side, the client slices a fresh copy of the active volume buffer before transferring ownership so the 2D slice viewer never loses its live typed array. On the response side, the worker transfers the computed 3D ROI mask buffer or histogram bin buffer back to the main thread with zero byte duplication.</p>

<p>Stale results arriving out of order while a user clicks rapidly across slices or drags a tolerance slider cause more subtle defects in worker-backed interfaces than raw math latency does. As explored in our broader guide to <a href="/blog/resilient-web-workers-trusted-types-fallback-and-stale-response-guards">resilient Web Worker fallback patterns and stale-response guards</a>, every outgoing request increments a monotonic sequence counter recorded per task family (region growing, contour extraction, histogram, or QA scan). Tracking separate sequence counters per task family ensures a rapid histogram refresh never cancels an in-flight 3D region grow.</p>

<p>When a worker reply arrives, hits its 1,000 ms timeout, or drains during a worker crash, the client compares the request's sequence number against the latest sequence for that task family. If a newer request in the same family is already in flight, the stale promise rejects with a typed superseded error so the caller ignores it cleanly without overwriting newer state or triggering a redundant fallback. Whenever a worker errors, throws while posting a message, exceeds its 1,000 ms timeout, or cannot be constructed under strict CSP or SSR, non-superseded requests settle through their synchronous main-thread counterpart, and the crashed worker instance is terminated and cleared so the next interaction spawns a fresh thread.</p>

<h2>Trade-offs worth weighing before shipping this pattern</h2>

<p>Every choice in this codec and worker stack trades one constraint for another, and those boundaries are worth stating plainly:</p>

<ul>
  <li>Two-pass normalization over a binary view eliminates the 134 MB float64 heap spike on 256-cubed volumes at the cost of reading the raw buffer twice and quantizing scalars down to 8-bit intensities. That is a great fit for interactive structural T1 visualization, masks, and exploratory ROI tools. If you are building a quantitative PET SUV or CT Hounsfield unit workstation that requires full 32-bit float precision during measurement, keep a float32 measurement buffer alongside the 8-bit display buffer.</li>
  <li>Cloning the volume buffer before posting it to the worker adds one transient copy per request so the main thread retains its live array for immediate slice redraws. Switching to shared memory eliminates that copy at the cost of enforcing cross-origin isolation headers across every route and third-party embed.</li>
  <li>A fixed 1,000 ms worker timeout keeps the UI responsive if a worker wedges, and it works well for interactive 96-cube and moderate ROI operations. On slower mobile CPUs running a worst-case unmasked 256-cubed flood-fill, a 1-second timer can trip before the worker finishes and trigger a synchronous fallback on the main thread. If your primary workload is huge unmasked fills, scale the timeout with voxel count or run progressive chunked search inside the worker.</li>
</ul>

<p>Writing binary format parsers and worker state machines by hand in TypeScript takes more upfront care than dropping in a black-box dependency. The payoff is a small, inspectable, zero-WebAssembly pipeline where every byte offset, decompression ceiling, affine tolerance, and cancellation race stays explicit and testable.</p>
`,
};
