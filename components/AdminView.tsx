"use client";

import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import { COLLEGE_NAME, FAQ_CATEGORIES, SAMPLE_FAQS } from "@/lib/sample-data";
import type { FaqCategory } from "@/lib/types";
import { AppShell } from "./AppShell";

const MAX_BYTES = 4 * 1024 * 1024; // 4 MB limit per docs/02
const ADMIN_PASSWORD_HEADER = "x-admin-password";
const UPLOAD_TIMEOUT_MS = 90_000;

interface LoadFaqResult {
  ok?: boolean;
  total?: number;
  inserted?: number;
  updated?: number;
  removed?: number;
  dimensions?: number;
  error?: string;
}

interface UploadResult {
  ok?: boolean;
  filename?: string;
  category?: string;
  totalPages?: number;
  pagesWithText?: number;
  chunksSaved?: number;
  replacedChunks?: number;
  dimensions?: number;
  error?: string;
}

interface KnowledgeDocRow {
  source: string;
  category: string;
  chunkCount: number;
  pageCount: number | null;
  isSample: boolean;
  addedAt: string;
}

interface DocumentsApiResponse {
  documents?: KnowledgeDocRow[];
  error?: string;
}

type UploadStatusKind = "idle" | "progress" | "success" | "rejected";

export function AdminView() {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Stage 4: Admin-only FAQ loader
  const [isLoadingFaqs, setIsLoadingFaqs] = useState(false);
  const [faqLoadStatus, setFaqLoadStatus] = useState<{
    kind: "idle" | "success" | "error";
    message: string;
  }>({ kind: "idle", message: "" });

  // Stage 5: Real PDF upload
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [category, setCategory] = useState<FaqCategory>("Academics");
  const [uploadState, setUploadState] = useState<UploadStatusKind>("idle");
  const [statusMessage, setStatusMessage] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Protected document list from MongoDB chunks (loaded only with ADMIN_PASSWORD)
  const [documents, setDocuments] = useState<KnowledgeDocRow[]>([]);
  const [hasLoadedDocs, setHasLoadedDocs] = useState(false);
  const [isLoadingDocs, setIsLoadingDocs] = useState(false);
  const [docsError, setDocsError] = useState<string | null>(null);

  const clearFileInput = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const acceptSelectedFile = (file: File | null) => {
    if (!file) {
      setSelectedFile(null);
      setUploadState("idle");
      setStatusMessage("");
      return;
    }

    const isPdf =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

    if (!isPdf) {
      setSelectedFile(null);
      clearFileInput();
      setUploadState("rejected");
      setStatusMessage(
        `"${file.name}" was rejected because only text PDF files (.pdf) are accepted.`
      );
      return;
    }

    if (file.size === 0) {
      setSelectedFile(null);
      clearFileInput();
      setUploadState("rejected");
      setStatusMessage(`"${file.name}" is empty. Please choose a valid PDF.`);
      return;
    }

    if (file.size > MAX_BYTES) {
      setSelectedFile(null);
      clearFileInput();
      setUploadState("rejected");
      setStatusMessage(
        `"${file.name}" is larger than 4 MB. Please pick a smaller PDF.`
      );
      return;
    }

    setSelectedFile(file);
    setUploadState("idle");
    setStatusMessage("");
  };

  const refreshDocuments = async (overridePassword?: string) => {
    const activePassword = overridePassword ?? password;
    if (!activePassword.trim()) {
      setDocsError("Enter your ADMIN_PASSWORD above first to load the document list.");
      return;
    }

    setIsLoadingDocs(true);
    try {
      const res = await fetch("/api/admin/documents", {
        cache: "no-store",
        headers: {
          [ADMIN_PASSWORD_HEADER]: activePassword,
        },
      });
      const data = (await res.json().catch(() => ({}))) as DocumentsApiResponse;
      if (!res.ok) {
        setDocsError(
          data.error || "Could not load document list from MongoDB Atlas."
        );
        return;
      }
      setDocsError(null);
      setHasLoadedDocs(true);
      setDocuments(Array.isArray(data.documents) ? data.documents : []);
    } catch {
      setDocsError("Could not reach the server to load the document list.");
    } finally {
      setIsLoadingDocs(false);
    }
  };

  const handleLoadFaqs = async () => {
    if (isLoadingFaqs) return;

    if (!password.trim()) {
      setFaqLoadStatus({
        kind: "error",
        message: "Enter your ADMIN_PASSWORD first to load FAQ entries.",
      });
      return;
    }

    setIsLoadingFaqs(true);
    setFaqLoadStatus({ kind: "idle", message: "" });

    try {
      const response = await fetch("/api/admin/load-faqs", {
        method: "POST",
        headers: {
          [ADMIN_PASSWORD_HEADER]: password,
        },
      });

      const data = (await response.json().catch(() => ({}))) as LoadFaqResult;

      if (!response.ok) {
        setFaqLoadStatus({
          kind: "error",
          message:
            data.error || "Could not load FAQ entries into MongoDB Atlas.",
        });
        return;
      }

      setFaqLoadStatus({
        kind: "success",
        message: `Loaded ${data.total ?? SAMPLE_FAQS.length} FAQ entries into "chunks" (${data.inserted ?? 0} new, ${data.updated ?? 0} updated, ${data.removed ?? 0} removed) with ${data.dimensions ?? 768}-dimension embeddings.`,
      });
      void refreshDocuments(password);
    } catch {
      setFaqLoadStatus({
        kind: "error",
        message:
          "Could not reach the server. Please check your connection and try again.",
      });
    } finally {
      setIsLoadingFaqs(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    acceptSelectedFile(e.target.files?.[0] ?? null);
  };

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (uploadState !== "progress") {
      setIsDragging(true);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (uploadState !== "progress") {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (uploadState === "progress") return;
    const droppedFile = e.dataTransfer.files?.[0] ?? null;
    acceptSelectedFile(droppedFile);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (uploadState === "progress") return;

    if (!password.trim()) {
      setUploadState("rejected");
      setStatusMessage("Enter your ADMIN_PASSWORD first to upload a PDF.");
      return;
    }

    if (!selectedFile) {
      setUploadState("rejected");
      setStatusMessage("Choose a PDF file under 4 MB first.");
      return;
    }

    setUploadState("progress");
    setStatusMessage(
      `Uploading "${selectedFile.name}", extracting text page by page, creating embeddings, and storing chunks in MongoDB Atlas…`
    );

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("category", category);

      const response = await fetch("/api/admin/upload", {
        method: "POST",
        headers: {
          [ADMIN_PASSWORD_HEADER]: password,
        },
        body: formData,
        signal: controller.signal,
      });

      const data = (await response.json().catch(() => ({}))) as UploadResult;

      if (!response.ok) {
        setUploadState("rejected");
        setStatusMessage(
          data.error || "Upload failed. Please check the file and try again."
        );
        return;
      }

      const replacedNote =
        (data.replacedChunks ?? 0) > 0
          ? ` Replaced ${data.replacedChunks} old chunk${data.replacedChunks === 1 ? "" : "s"} with the same file name.`
          : "";

      setUploadState("success");
      setStatusMessage(
        `Saved "${data.filename}" (${data.pagesWithText ?? 0}/${data.totalPages ?? 0} pages with text, ${data.chunksSaved ?? 0} chunks, ${data.dimensions ?? 768}-dim embeddings).${replacedNote}`
      );
      setSelectedFile(null);
      clearFileInput();
      void refreshDocuments(password);
    } catch (error) {
      setUploadState("rejected");
      if (error instanceof DOMException && error.name === "AbortError") {
        setStatusMessage(
          "The upload took longer than 90 seconds and was stopped. Try splitting the PDF into fewer pages and uploading again."
        );
      } else {
        setStatusMessage(
          "Could not reach the server while uploading. Check your connection and try again."
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
    }
  };

  return (
    <AppShell activePath="/admin">
      <div className="mx-auto flex w-full max-w-[920px] flex-1 flex-col px-4 py-8 sm:px-8 sm:py-12">
        <header className="mb-8">
          <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#9a9a9a]">
            <span>{COLLEGE_NAME}</span>
            <span aria-hidden="true">·</span>
            <span>Admin tools</span>
          </div>
          <h1 className="text-[30px] sm:text-[40px] font-medium tracking-[-0.04em] leading-[1.12] text-white [text-wrap:balance]">
            Manage campus{" "}
            <span className="font-editorial text-[1.12em] text-[#b4b4bc]">
              documents.
            </span>
          </h1>
          <p className="mt-3 max-w-[600px] text-[14.5px] sm:text-[15px] leading-relaxed text-[#9a9a9a]">
            Enter your server <code className="text-[#d8d8de]">ADMIN_PASSWORD</code>{" "}
            to upload text-based PDFs (under 4 MB), reload the shared FAQ file, or
            view documents stored in MongoDB Atlas.
          </p>
        </header>

        {/* Shared Admin Password */}
        <section
          aria-labelledby="auth-heading"
          className="mb-6 rounded-[12px] border border-white/14 bg-[#0b0b0e]/90 p-5 sm:p-6"
        >
          <h2 id="auth-heading" className="text-[15px] font-medium text-white mb-1">
            Admin access
          </h2>
          <p className="text-[12.5px] text-[#8d8d95] mb-3.5">
            This is your own app password (unrelated to your MongoDB Atlas
            password). It is checked on the server and never saved in your browser.
          </p>
          <div className="relative flex items-center">
            <label htmlFor="admin-password" className="sr-only">
              Admin password
            </label>
            <input
              id="admin-password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter ADMIN_PASSWORD from your server secrets"
              autoComplete="off"
              className="h-11 w-full rounded-[8px] border border-white/14 bg-black/60 px-3.5 pr-16 text-[14px] text-white placeholder:text-[#6f6f78] focus:border-white/40 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-2 rounded-[5px] px-2.5 py-1 text-[12px] font-medium text-[#a1a1aa] hover:text-white whitespace-nowrap"
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </section>

        {/* Stage 5: Real PDF Upload form */}
        <section
          aria-labelledby="upload-heading"
          className="mb-6 rounded-[12px] border border-white/14 bg-[#0b0b0e]/90 p-5 sm:p-6"
        >
          <div className="mb-5">
            <h2 id="upload-heading" className="text-[16px] font-medium text-white">
              Upload PDF document
            </h2>
            <p className="mt-1 text-[12.5px] text-[#8d8d95]">
              Text PDFs only · Max size 4 MB · Drag and drop or click Choose PDF ·
              Re-uploading the same file name replaces its old chunks
            </p>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {/* Category picker */}
            <div>
              <label
                htmlFor="pdf-category"
                className="mb-1.5 block text-[13px] font-medium text-[#d8d8de]"
              >
                Category
              </label>
              <select
                id="pdf-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as FaqCategory)}
                className="h-11 w-full sm:w-64 rounded-[8px] border border-white/14 bg-black/70 px-3.5 text-[14px] text-white focus:border-white/40 focus:outline-none"
              >
                {FAQ_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat} className="bg-[#0b0b0e] text-white">
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {/* Drag-and-drop + native label file picker */}
            <div>
              <label
                htmlFor="pdf-file"
                className="mb-1.5 block text-[13px] font-medium text-[#d8d8de]"
              >
                PDF file
              </label>
              <div
                onDragEnter={handleDragEnter}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`flex flex-col gap-3 rounded-[9px] border border-dashed p-4 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                  isDragging
                    ? "border-white/60 bg-white/[0.08]"
                    : "border-white/20 bg-black/45"
                }`}
              >
                <div className="min-w-0">
                  <p className="text-[13.5px] text-white truncate">
                    {isDragging
                      ? "Drop your PDF here"
                      : selectedFile
                      ? selectedFile.name
                      : "No file selected"}
                  </p>
                  <p className="mt-0.5 text-[12px] text-[#8d8d95] tabular-nums">
                    {selectedFile
                      ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Ready to upload`
                      : "Drag and drop a .pdf here, or click Choose PDF (max 4 MB)"}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    ref={fileInputRef}
                    id="pdf-file"
                    type="file"
                    accept=".pdf,application/pdf"
                    onChange={handleFileChange}
                    disabled={uploadState === "progress"}
                    className="sr-only"
                  />
                  <label
                    htmlFor="pdf-file"
                    className={`btn-ghost h-10 px-3.5 text-[13px] whitespace-nowrap cursor-pointer ${
                      uploadState === "progress"
                        ? "pointer-events-none opacity-45"
                        : ""
                    }`}
                  >
                    Choose PDF
                  </label>
                  {selectedFile && uploadState !== "progress" && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFile(null);
                        setUploadState("idle");
                        setStatusMessage("");
                        clearFileInput();
                      }}
                      className="text-[12.5px] text-[#9a9a9a] hover:text-white px-2 py-2 whitespace-nowrap"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            {uploadState !== "idle" && (
              <div
                role="status"
                aria-live="polite"
                className={`rounded-[8px] border px-4 py-3 text-[13px] leading-relaxed ${
                  uploadState === "rejected"
                    ? "border-red-400/35 bg-red-950/25 text-red-100"
                    : uploadState === "success"
                    ? "border-emerald-400/30 bg-emerald-950/20 text-emerald-100"
                    : "border-white/20 bg-white/[0.04] text-[#e5e5ea]"
                }`}
              >
                <div className="font-medium mb-1">
                  {uploadState === "progress" && "Processing PDF…"}
                  {uploadState === "success" && "Upload complete"}
                  {uploadState === "rejected" && "Upload rejected"}
                </div>
                <p
                  className={
                    uploadState === "rejected"
                      ? "text-red-200/85"
                      : uploadState === "success"
                      ? "text-emerald-200/85"
                      : "text-[#b8b8c0]"
                  }
                >
                  {statusMessage}
                </p>
                {uploadState === "progress" && (
                  <div
                    className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10"
                    aria-hidden="true"
                  >
                    <div className="cg-progress-bar h-full w-1/3 rounded-full bg-white/80" />
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={uploadState === "progress"}
                className="btn-solid h-11 px-5 text-[13.5px] whitespace-nowrap"
              >
                {uploadState === "progress" ? "Uploading…" : "Upload PDF"}
              </button>
              <span className="text-[12px] text-[#8d8d95]">
                Scanned image PDFs with no selectable text are rejected.
              </span>
            </div>
          </form>
        </section>

        {/* Stage 4: FAQ vector loader */}
        <section
          aria-labelledby="faq-loader-heading"
          className="rounded-[12px] border border-white/14 bg-[#0b0b0e]/90 p-5 sm:p-6"
        >
          <div className="mb-4">
            <h2
              id="faq-loader-heading"
              className="text-[16px] font-medium text-white"
            >
              Reload FAQ entries into MongoDB Atlas
            </h2>
            <p className="mt-1 text-[12.5px] text-[#8d8d95]">
              Reads <code className="text-[#c8c8ce]">data/faqs.json</code> (
              <span className="tabular-nums">{SAMPLE_FAQS.length}</span> entries)
              · Upserts without duplicates
            </p>
          </div>

          {faqLoadStatus.kind !== "idle" && (
            <div
              role="status"
              aria-live="polite"
              className={`mb-4 rounded-[8px] border px-4 py-3 text-[13px] leading-relaxed ${
                faqLoadStatus.kind === "error"
                  ? "border-red-400/35 bg-red-950/25 text-red-100"
                  : "border-emerald-400/30 bg-emerald-950/20 text-emerald-100"
              }`}
            >
              {faqLoadStatus.message}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleLoadFaqs()}
              disabled={isLoadingFaqs}
              className="btn-ghost h-10 px-4 text-[13px] whitespace-nowrap"
            >
              {isLoadingFaqs ? "Loading FAQ embeddings…" : "Load FAQ entries into Atlas"}
            </button>
            <span className="text-[12px] text-[#8d8d95]">
              Atlas index: <code className="text-[#c8c8ce]">campusgenie_chunks_vector</code>{" "}
              (768 dims, cosine)
            </span>
          </div>
        </section>

        {/* Protected document list from MongoDB Atlas */}
        <section aria-labelledby="documents-heading" className="mt-10">
          <div className="mb-4 flex items-center justify-between gap-4">
            <h2 id="documents-heading" className="text-[16px] font-medium text-white">
              Documents in MongoDB Atlas
            </h2>
            <div className="flex items-center gap-3">
              {hasLoadedDocs && (
                <span className="text-[12.5px] text-[#8d8d95] tabular-nums whitespace-nowrap">
                  {documents.length} source{documents.length === 1 ? "" : "s"}
                </span>
              )}
              <button
                type="button"
                onClick={() => void refreshDocuments()}
                disabled={isLoadingDocs}
                className="btn-ghost h-8 px-3 text-[12px] whitespace-nowrap"
              >
                {hasLoadedDocs ? "Refresh" : "Load list"}
              </button>
            </div>
          </div>

          {docsError ? (
            <div className="rounded-[12px] border border-amber-300/25 bg-amber-950/20 px-5 py-4 text-[13px] text-amber-100">
              {docsError}
            </div>
          ) : isLoadingDocs ? (
            <div className="rounded-[12px] border border-white/14 bg-[#0b0b0e]/90 px-5 py-8 text-center text-[13.5px] text-[#9a9a9a]">
              Loading documents from MongoDB Atlas…
            </div>
          ) : !hasLoadedDocs ? (
            <div className="rounded-[12px] border border-white/14 bg-[#0b0b0e]/90 px-5 py-8 text-center text-[13.5px] text-[#9a9a9a]">
              Protected by your admin password. Enter{" "}
              <code className="text-[#d8d8de]">ADMIN_PASSWORD</code> above and
              click <span className="text-white">Load list</span>.
            </div>
          ) : documents.length === 0 ? (
            <div className="rounded-[12px] border border-white/14 bg-[#0b0b0e]/90 px-5 py-8 text-center text-[13.5px] text-[#9a9a9a]">
              No documents or FAQ chunks are stored in MongoDB Atlas yet. Upload a
              PDF or load <code className="text-[#d8d8de]">data/faqs.json</code>{" "}
              above.
            </div>
          ) : (
            <div className="overflow-hidden rounded-[12px] border border-white/14 bg-[#0b0b0e]/90">
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/10 text-[11.5px] font-medium uppercase tracking-[0.05em] text-[#8d8d95]">
                      <th className="px-5 py-3">Document</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3 text-right">Pages</th>
                      <th className="px-4 py-3 text-right">Chunks</th>
                      <th className="px-5 py-3 text-right">Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.08] text-[13.5px]">
                    {documents.map((doc) => (
                      <tr
                        key={doc.source}
                        className="transition-colors hover:bg-white/[0.03]"
                      >
                        <td className="px-5 py-3.5 font-medium text-white">
                          <div className="flex items-center gap-2.5">
                            <span className="truncate">{doc.source}</span>
                            {doc.isSample && (
                              <span className="sample-tag shrink-0">Sample</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-[#a1a1aa]">{doc.category}</td>
                        <td className="px-4 py-3.5 text-right text-[#d8d8de] tabular-nums">
                          {doc.pageCount ?? "—"}
                        </td>
                        <td className="px-4 py-3.5 text-right text-[#a1a1aa] tabular-nums">
                          {doc.chunkCount}
                        </td>
                        <td className="px-5 py-3.5 text-right text-[#8d8d95] tabular-nums">
                          {doc.addedAt}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ul className="divide-y divide-white/[0.08] sm:hidden">
                {documents.map((doc) => (
                  <li key={doc.source} className="px-4 py-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[13.5px] font-medium text-white break-all">
                        {doc.source}
                      </span>
                      {doc.isSample && <span className="sample-tag shrink-0">Sample</span>}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#8d8d95] tabular-nums">
                      <span>{doc.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {doc.pageCount ? `${doc.pageCount} pages` : "FAQ"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{doc.chunkCount} chunks</span>
                      <span aria-hidden="true">·</span>
                      <span>{doc.addedAt}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
