import { sanitizeRichTextWithoutImage } from "@/lib/rich-text";
import styles from "./rich-content.module.css";

export function RichContent({ html, omitImage }: { html: string; omitImage?: string }) {
  return <div className={`rich-content ${styles.content}`} dangerouslySetInnerHTML={{ __html: sanitizeRichTextWithoutImage(html, omitImage) }} />;
}
