"use client";

import Image from "next/image";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { guideImage } from "@/lib/guide-media";
import { scrollWindowToTop } from "@/lib/scroll-window";
import styles from "./blog-guide-list.module.css";

export type GuideCard = {
  href: string;
  title: string;
  caption: string;
  intro?: string;
  imageUrl: string;
  imageAlt?: string;
};

function pageSizeForWidth(width: number, singleRow: boolean) {
  if (singleRow) {
    if (width >= 1280) return 4;
    if (width >= 768) return 3;
    if (width >= 480) return 2;
    return 1;
  }
  if (width >= 1280) return 10; // 5 × 2
  if (width >= 768) return 8; // 4 × 2
  return 4; // 2 × 2
}

export function BlogGuideList({
  items,
  singleRow = false,
}: {
  items: GuideCard[];
  singleRow?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(singleRow ? 1 : 4);

  useEffect(() => {
    const sync = () => setPageSize(pageSizeForWidth(window.innerWidth, singleRow));
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, [singleRow]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("it");
    if (!q) return items;
    return items.filter((guide) => {
      const haystack = [
        guide.title,
        guide.caption,
        guide.intro || "",
        guide.imageAlt || "",
      ]
        .join(" ")
        .toLocaleLowerCase("it");
      return haystack.includes(q);
    });
  }, [items, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visible = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  function goToPage(next: number) {
    setPage(next);
    scrollWindowToTop();
  }

  return (
    <div className={singleRow ? `${styles.wrap} ${styles.singleRow}` : styles.wrap}>
      <label className={styles.search}>
        <Search size={18} aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
          placeholder="Cerca una guida o un consiglio…"
          aria-label="Cerca articoli"
        />
      </label>

      {filtered.length ? (
        <div className={styles.grid}>
          {visible.map((guide) => (
            <Link
              key={guide.href}
              data-cms-reference="article"
              href={guide.href}
              className={`${styles.article} card overflow-hidden no-underline text-inherit`}
            >
              {guide.imageUrl && <div className={styles.articleMedia}>
                <Image
                  src={guideImage(guide)}
                  alt={guide.imageAlt || ""}
                  fill
                  sizes={singleRow
                    ? "(min-width: 1280px) 25vw, (min-width: 768px) 33vw, (min-width: 480px) 50vw, 100vw"
                    : "(min-width: 1280px) 18vw, (min-width: 768px) 22vw, 45vw"}
                  className="object-cover"
                />
              </div>}
              <div className={styles.articleBody}>
                <h2 className={`title-md ${styles.articleTitle}`}>
                  {guide.title}
                </h2>
                {guide.caption && <p className={`body-sm ${styles.articleCaption}`}>
                  {guide.caption}
                </p>}
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <p className="card body-md p-8 text-center">
          {query.trim()
            ? `Nessun articolo corrisponde a “${query.trim()}”.`
            : "Nessuna guida in questo elenco."}
        </p>
      )}
      {filtered.length > pageSize && (
        <nav className={styles.pagination} aria-label="Pagine degli articoli">
          <button
            type="button"
            className="button-secondary"
            aria-label="Pagina precedente"
            disabled={currentPage === 1}
            onClick={() => goToPage(currentPage - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <span aria-live="polite">
            Pagina {currentPage} di {totalPages}
          </span>
          <button
            type="button"
            className="button-secondary"
            aria-label="Pagina successiva"
            disabled={currentPage >= totalPages}
            onClick={() => goToPage(currentPage + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </nav>
      )}
    </div>
  );
}
