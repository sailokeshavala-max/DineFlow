import AdvancedMenu from "./AdvancedMenu";

import {
  Children,
  isValidElement,
  useState,
} from "react";

import type { ReactNode } from "react";

import MenuManagement from "./MenuManagement";
import StaffManagement from "./StaffManagement";
import TableManagement from "./TableManagement";
import OrderHistory from "./OrderHistory";
import RestaurantSettings from "./RestaurantSettings";
import RevenueAnalytics from "./RevenueAnalytics";

import "./AdminWorkspace.css";

const tabs = [
  {
    id: "overview",
    label: "Overview",
    icon: "▦",
    component: null,
  },
  {
    id: "menu",
    label: "Menu Management",
    icon: "🍽️",
    component: MenuManagement,
  },
  {
    id: "options",
    label: "Food Images & Options",
    icon: "✦",
    component: AdvancedMenu,
  },
  {
    id: "staff",
    label: "Staff Management",
    icon: "👥",
    component: StaffManagement,
  },
  {
    id: "tables",
    label: "Tables & QR",
    icon: "▤",
    component: TableManagement,
  },
  {
    id: "orders",
    label: "Order History",
    icon: "📋",
    component: OrderHistory,
  },
  {
    id: "analytics",
    label: "Sales Analytics",
    icon: "📊",
    component: RevenueAnalytics,
  },
  {
    id: "settings",
    label: "Settings",
    icon: "⚙️",
    component: RestaurantSettings,
  },
] as const;

type Section = typeof tabs[number]["id"];

interface Props {
  children: ReactNode;
}

export default function AdminWorkspace({
  children,
}: Props) {

  const [active, setActive] =
    useState<Section>("overview");

  const sections: Record<Section, ReactNode[]> = {
    overview: [],
    menu: [],
    options: [],
    staff: [],
    tables: [],
    orders: [],
    analytics: [],
    settings: [],
  };

  // Organize the existing admin components
  // without changing their internal code.

  Children.toArray(children).forEach((child) => {

    const matchingTab = isValidElement(child)
      ? tabs.find(
          (tab) =>
            tab.component !== null &&
            child.type === tab.component
        )
      : undefined;

    sections[
      matchingTab?.id ?? "overview"
    ].push(child);

  });

  function navigate(section: Section) {
    setActive(section);

    window.scrollTo({
      top: 0,
      behavior: "auto",
    });
  }

  return (

    <div className="aw-layout">

      {/* SIDEBAR */}

      <aside className="aw-sidebar">

        <div className="aw-brand">

          <div className="aw-logo">D</div>

          <div>
            <h2>DineFlow</h2>
            <p>Administration</p>
          </div>

        </div>

        <p className="aw-label">
          WORKSPACE
        </p>

        <nav
          className="aw-navigation"
          aria-label="Admin navigation"
        >

          {tabs.map((tab) => (

            <button
              type="button"
              key={tab.id}

              className={
                `aw-nav-button ${
                  active === tab.id
                    ? "aw-active"
                    : ""
                }`
              }

              aria-pressed={active === tab.id}

              onClick={() =>
                navigate(tab.id)
              }
            >

              <span
                className="aw-icon"
                aria-hidden="true"
              >
                {tab.icon}
              </span>

              <span>{tab.label}</span>

            </button>

          ))}

        </nav>

        <div className="aw-sidebar-footer">

          <span className="aw-status-dot" />

          Admin Workspace

          <small>DineFlow v0.1</small>

        </div>

      </aside>

      {/* MAIN CONTENT */}

      <div className="aw-content">

        <div className="aw-breadcrumb">

          Administration

          <span>/</span>

          <strong>
            {tabs.find(
              (tab) => tab.id === active
            )?.label}
          </strong>

        </div>

        {tabs.map((tab) => (

          <section
            key={tab.id}
            className="aw-panel"
            aria-label={tab.label}
            hidden={active !== tab.id}
          >

            {sections[tab.id].length > 0
              ? sections[tab.id]
              : (
                <p>
                  This section is not connected yet.
                </p>
              )}

          </section>

        ))}

      </div>

    </div>

  );
}
