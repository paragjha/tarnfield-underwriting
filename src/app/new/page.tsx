import { newSubmission } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { session } from "@/lib/session";

export const metadata = { title: "Add submission" };
export default async function Page() {
  const { me } = await session();
  if (me.role !== "assistant") return <p>Only an underwriting assistant can add a submission. Switch person at the top of the page.</p>;
  return (
    <div className="max-w-2xl"><h1 className="font-serif text-3xl">Add submission</h1><p className="mt-1 mb-6 text-body">Stands in for the shared inbox. Use invented details only: the agents send what you add to a model service.</p>
      <ActionForm action={newSubmission} submit="Add to queue" pending="Adding">
        <div className="mb-4 grid gap-4 sm:grid-cols-2"><label className="font-semibold">Broker name<input name="broker" required className="field mt-1 font-normal" /></label><label className="font-semibold">Brokerage<input name="firm" required className="field mt-1 font-normal" /></label></div>
        <label className="mb-4 block font-semibold">Subject<input name="subject" required className="field mt-1 font-normal" /></label>
        <label className="mb-4 block font-semibold">Email text<textarea name="email" required minLength={10} rows={7} className="field mt-1 font-normal" /></label>
        <label className="mb-5 block font-semibold">Attachments<span className="hint block font-normal">PDF or XLSX, up to six files and 3.5 MB in total</span><input type="file" name="files" multiple accept=".pdf,.xlsx" className="mt-1 block w-full font-normal" /></label>
      </ActionForm></div>
  );
}
