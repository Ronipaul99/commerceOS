"use client";

import { useEffect, useRef } from "react";
import { FileText, Home, ImageIcon, Link2, ReceiptText } from "lucide-react";
import { AdminLink } from "./activity";
import { useAdmin } from "./shell";

const tabs = [
  { name: "Homepage", key: "homepage", Icon: Home },
  { name: "Banners & Carousel", key: "banners", Icon: ImageIcon },
  { name: "Static Pages", key: "pages", Icon: FileText },
  { name: "Menus & Links", key: "menus", Icon: Link2 },
  { name: "Billing Details", key: "billing", Icon: ReceiptText },
];

export function CmsTabs({
  tab,
  dirty = false,
}: {
  tab: string;
  dirty?: boolean;
}) {
  const { session } = useAdmin();
  const navigation = useRef<HTMLElement>(null);
  useEffect(() => {
    navigation.current?.querySelector('[aria-current="page"]')?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }, [tab]);
  const visible =
    session.role === "CONTENT_MANAGER"
      ? tabs.filter((area) => area.key !== "billing")
      : tabs;

  return (
    <nav ref={navigation} className="cms-tabs" aria-label="Content areas">
      {visible.map(({ name, key, Icon }) => (
        <AdminLink
          key={key}
          href={`/admin/content?tab=${key}`}
          aria-current={tab === key ? "page" : undefined}
          onClick={(event) => {
            if (dirty && !window.confirm("Leave without saving your changes?"))
              event.preventDefault();
          }}
        >
          <Icon size={23} aria-hidden="true" />
          {name}
        </AdminLink>
      ))}
    </nav>
  );
}
