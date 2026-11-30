"use client";

import { useEffect, useRef } from "react";

export function CmsPreviewMount({
  id,
  inline = false,
}: {
  id: string;
  inline?: boolean;
}) {
  const mount = useRef<HTMLElement>(null);
  useEffect(() => {
    if (mount.current) mount.current.dataset.cmsMounted = "true";
  }, []);
  const Tag = inline ? "span" : "div";
  return <Tag id={id} ref={mount as never} />;
}

export function observePreviewMounts(doc: Document, update: () => void) {
  const observer = new MutationObserver(update);
  observer.observe(doc.body, {
    attributes: true,
    attributeFilter: ["data-cms-mounted"],
    subtree: true,
  });
  update();
  return () => observer.disconnect();
}
