import Link from "next/link";
export default function NotFound() {
  return <><h1 className="font-serif text-3xl">Nothing here</h1><p className="mt-2">This page may belong to a demo you have since reset. <Link className="link" href="/">Go to submissions</Link></p></>;
}
