"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase-browser";
import {
  prepareDocument,
  recordDocument,
  prepareLogo,
  recordLogo,
} from "@/app/carrier/registration/actions";
import { DOCUMENT_KINDS } from "@/lib/delivery-agents-shared";
import { inputClass, buttonClass } from "@/components/carrier/Shell";

const DOCUMENT_BUCKET = "agent-documents";
const LOGO_BUCKET = "agent-public";
const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

/**
 * Uploading a certificate.
 *
 * Three steps, as elsewhere on the site: ask the server for a signed upload
 * URL, send the file straight to storage with it, then tell the server what
 * landed. The file never passes through the app, so a 9MB scan of an
 * insurance schedule does not hit the request body limit.
 */
export function DocumentUpload() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);

    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0) {
      setError("Choose a file to upload.");
      return;
    }
    if (file.size > MAX_DOCUMENT_BYTES) {
      setError("That file is larger than 10MB. Send a smaller scan.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      const prepared = await prepareDocument(file.name);
      if (!prepared.ok) throw new Error(prepared.message);

      const { error: upErr } = await browserClient()
        .storage.from(DOCUMENT_BUCKET)
        .uploadToSignedUrl(prepared.path, prepared.token, file);
      if (upErr) throw new Error(upErr.message);

      const recorded = await recordDocument({
        path: prepared.path,
        kind: String(data.get("kind") ?? "other"),
        fileName: file.name,
        expiresOn: String(data.get("expires_on") ?? ""),
      });
      if (!recorded.ok) throw new Error(recorded.message);

      form.reset();
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "The upload did not complete. Try again."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4 px-6 py-5 sm:grid-cols-2">
      <label className="block sm:col-span-2">
        <span className="text-[10px] font-extrabold tracking-[0.13em] text-stone uppercase">
          File
        </span>
        <input
          type="file"
          name="file"
          required
          accept=".pdf,.jpg,.jpeg,.png,.webp"
          className="mt-2 block w-full cursor-pointer rounded-lg border border-sand-deep bg-sand px-3.5 py-2.5 text-sm text-ink-soft file:mr-3 file:rounded file:border-0 file:bg-forest file:px-3 file:py-1.5 file:text-sm file:text-paper"
        />
      </label>

      <label className="block">
        <span className="text-[10px] font-extrabold tracking-[0.13em] text-stone uppercase">
          What is it
        </span>
        <select name="kind" defaultValue="insurance" className={`mt-2 ${inputClass}`}>
          {DOCUMENT_KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="text-[10px] font-extrabold tracking-[0.13em] text-stone uppercase">
          Expires on
        </span>
        <input type="date" name="expires_on" className={`mt-2 ${inputClass}`} />
      </label>

      {error && (
        <p className="rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-2.5 text-[12.5px] text-ink sm:col-span-2">
          {error}
        </p>
      )}

      <div className="sm:col-span-2">
        <button type="submit" disabled={busy} className={buttonClass}>
          {busy ? "Uploading" : "Upload"}
        </button>
      </div>
    </form>
  );
}

/** The logo that appears next to the company name in the directory. */
export function LogoUpload({ current }: { current: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const file = new FormData(form).get("logo");

    if (!(file instanceof File) || file.size === 0) {
      setError("Choose an image.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setError("That image is larger than 2MB.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      const prepared = await prepareLogo(file.name);
      if (!prepared.ok) throw new Error(prepared.message);

      const { error: upErr } = await browserClient()
        .storage.from(LOGO_BUCKET)
        .uploadToSignedUrl(prepared.path, prepared.token, file);
      if (upErr) throw new Error(upErr.message);

      const recorded = await recordLogo(prepared.path);
      if (!recorded.ok) throw new Error(recorded.message);

      form.reset();
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "The upload did not complete."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4">
      <span className="text-[10px] font-extrabold tracking-[0.13em] text-stone uppercase">
        {current ? "Replace your logo" : "Logo"}
      </span>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <input
          type="file"
          name="logo"
          required
          accept=".png,.jpg,.jpeg,.webp,.svg"
          className="block cursor-pointer rounded-lg border border-sand-deep bg-sand px-3.5 py-2.5 text-sm text-ink-soft file:mr-3 file:rounded file:border-0 file:bg-forest file:px-3 file:py-1.5 file:text-sm file:text-paper"
        />
        <button type="submit" disabled={busy} className={buttonClass}>
          {busy ? "Uploading" : "Upload"}
        </button>
      </div>
      <p className="mt-2 text-[12px] text-stone">
        Square works best. PNG, JPG, WebP or SVG, up to 2MB.
      </p>
      {error && (
        <p className="mt-2 rounded-lg border-l-4 border-[#C2453F] bg-[#C2453F]/5 px-4 py-2.5 text-[12.5px] text-ink">
          {error}
        </p>
      )}
    </form>
  );
}
