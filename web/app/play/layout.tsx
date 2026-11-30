import type { ReactNode } from "react";
import type { Metadata } from "next";
import { Archivo_Narrow, Cedarville_Cursive, Nanum_Pen_Script, Reenie_Beanie } from "next/font/google";
import "./play.css";

// One hand per writer: the constable's pen, Ines's copperplate, Theo's scrawl, and print for forms and the bar above.
const pen = Nanum_Pen_Script({ weight: "400", subsets: ["latin"], variable: "--font-pen" });
const ines = Cedarville_Cursive({ weight: "400", subsets: ["latin"], variable: "--font-ines" });
const theo = Reenie_Beanie({ weight: "400", subsets: ["latin"], variable: "--font-theo" });
const print = Archivo_Narrow({ weight: ["400", "500", "600", "700"], subsets: ["latin"], variable: "--font-print" });

export const metadata: Metadata = { title: "Hollow Creek" };

export default function PlayLayout({ children }: { children: ReactNode }) {
  return <div className={`hc-root ${pen.variable} ${ines.variable} ${theo.variable} ${print.variable}`}>{children}</div>;
}
