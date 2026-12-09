'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { useState } from 'react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FileTextIcon,
  HistoryIcon,
  MenuIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  UploadIcon,
  XIcon,
} from '@/components/Icons';

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface AppShellProps {
  activeNav: 'upload' | 'history';
  breadcrumbs: BreadcrumbItem[];
  title: string;
  subtitle: string;
  titleBadge?: ReactNode;
  headerActions?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  activeNav,
  breadcrumbs,
  title,
  subtitle,
  titleBadge,
  headerActions,
  children,
}: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-background text-on-background">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-on-background/40 z-30 lg:hidden"
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Shared Left Sidebar */}
      <aside
        aria-label="Primary navigation"
        className={`fixed inset-y-0 left-0 z-40 w-52 bg-surface border-r border-outline flex flex-col justify-between min-h-screen transform lg:translate-x-0 lg:static lg:shrink-0 transition-all duration-state-change ease-state-change ${
          sidebarCollapsed ? 'lg:w-16' : 'lg:w-52'
        } ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div>
          {/* Brand Header */}
          <div
            className={`py-md border-b border-outline flex items-center gap-xs ${
              sidebarCollapsed ? 'lg:px-sm lg:justify-center px-md justify-between' : 'px-md justify-between'
            }`}
          >
            <Link
              href="/"
              title="InvoiceGuard"
              className="flex items-center gap-sm min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
              onClick={() => setSidebarOpen(false)}
            >
              <div
                className="w-8 h-8 rounded bg-primary text-on-primary flex items-center justify-center relative shrink-0"
                aria-hidden="true"
              >
                <FileTextIcon className="w-4 h-4" />
                <ShieldCheckIcon className="w-3 h-3 absolute -bottom-0.5 -right-0.5 bg-surface text-primary rounded-full" />
              </div>
              <div
                className={`flex flex-col min-w-0 ${
                  sidebarCollapsed ? 'lg:hidden' : ''
                }`}
              >
                <span className="font-title text-title-md text-on-surface truncate">
                  InvoiceGuard
                </span>
                <span className="font-label text-label-md text-on-surface-variant truncate">
                  Accounts Payable
                </span>
              </div>
            </Link>

            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setSidebarOpen(false)}
              className="lg:hidden p-xs rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
            >
              <XIcon className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation Links + Desktop Collapse Arrow */}
          <nav
            className={`flex flex-col gap-xs ${
              sidebarCollapsed ? 'lg:p-sm p-md' : 'p-sm'
            }`}
          >
            <div
              className={`hidden lg:flex items-center pb-xs mb-xs border-b border-outline ${
                sidebarCollapsed ? 'justify-center' : 'justify-between px-sm'
              }`}
            >
              {!sidebarCollapsed && (
                <span className="font-label text-label-md text-on-surface-variant">
                  Navigation
                </span>
              )}
              <button
                type="button"
                aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={() => setSidebarCollapsed((prev) => !prev)}
                className="inline-flex items-center justify-center w-6 h-6 rounded border border-outline bg-background text-on-surface-variant hover:text-on-surface hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
              >
                {sidebarCollapsed ? (
                  <ChevronRightIcon className="w-3.5 h-3.5" />
                ) : (
                  <ChevronLeftIcon className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <Link
              href="/"
              title="Upload Invoice"
              aria-label="Upload Invoice"
              aria-current={activeNav === 'upload' ? 'page' : undefined}
              onClick={() => setSidebarOpen(false)}
              className={`flex items-center rounded px-sm py-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change ease-state-change ${
                sidebarCollapsed ? 'lg:justify-center justify-between' : 'justify-between gap-xs'
              } ${
                activeNav === 'upload'
                  ? 'bg-primary-container text-on-primary-container border border-outline'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
              }`}
            >
              <span className="flex items-center gap-sm min-w-0">
                <UploadIcon
                  className={`w-4 h-4 shrink-0 ${
                    activeNav === 'upload' ? 'text-primary' : ''
                  }`}
                />
                <span
                  className={`font-label text-label-lg whitespace-nowrap truncate ${
                    sidebarCollapsed ? 'lg:hidden' : ''
                  }`}
                >
                  Upload Invoice
                </span>
              </span>
              {!sidebarCollapsed && (
                <ChevronRightIcon
                  className={`w-3.5 h-3.5 shrink-0 hidden lg:block ${
                    activeNav === 'upload' ? 'text-primary opacity-100' : 'opacity-40'
                  }`}
                />
              )}
            </Link>

            <Link
              href="/invoices"
              title="Invoice History"
              aria-label="Invoice History"
              aria-current={activeNav === 'history' ? 'page' : undefined}
              onClick={() => setSidebarOpen(false)}
              className={`flex items-center rounded px-sm py-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-state-change ease-state-change ${
                sidebarCollapsed ? 'lg:justify-center justify-between' : 'justify-between gap-xs'
              } ${
                activeNav === 'history'
                  ? 'bg-primary-container text-on-primary-container border border-outline'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
              }`}
            >
              <span className="flex items-center gap-sm min-w-0">
                <HistoryIcon
                  className={`w-4 h-4 shrink-0 ${
                    activeNav === 'history' ? 'text-primary' : ''
                  }`}
                />
                <span
                  className={`font-label text-label-lg whitespace-nowrap truncate ${
                    sidebarCollapsed ? 'lg:hidden' : ''
                  }`}
                >
                  Invoice History
                </span>
              </span>
              {!sidebarCollapsed && (
                <ChevronRightIcon
                  className={`w-3.5 h-3.5 shrink-0 hidden lg:block ${
                    activeNav === 'history' ? 'text-primary opacity-100' : 'opacity-40'
                  }`}
                />
              )}
            </Link>
          </nav>
        </div>

        {/* Bottom Informational Label */}
        <div className={sidebarCollapsed ? 'lg:p-sm p-md border-t border-outline' : 'p-sm border-t border-outline'}>
          <div
            title="AI-assisted verification. Human review required."
            className={`flex items-start gap-sm p-sm rounded bg-surface-container ${
              sidebarCollapsed ? 'lg:justify-center' : ''
            }`}
          >
            <ShieldAlertIcon className="w-4 h-4 text-on-surface-variant shrink-0 mt-0.5" />
            <p
              className={`font-body text-body-sm text-on-surface ${
                sidebarCollapsed ? 'lg:hidden' : ''
              }`}
            >
              AI-assisted verification. Human review required.
            </p>
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Shared Main Header */}
        <header className="bg-surface border-b border-outline px-md lg:px-lg py-md">
          <div className="flex flex-wrap items-start justify-between gap-md">
            <div className="flex items-center gap-sm min-w-0">
              <button
                type="button"
                aria-label="Open navigation menu"
                onClick={() => setSidebarOpen(true)}
                className="lg:hidden p-sm rounded border border-outline text-on-surface hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <MenuIcon className="w-5 h-5" />
              </button>
              <div className="flex flex-col gap-xs min-w-0">
                <nav
                  aria-label="Breadcrumb"
                  className="flex flex-wrap items-center gap-xs text-on-surface-variant"
                >
                  {breadcrumbs.map((crumb, index) => (
                    <span key={`${crumb.label}-${index}`} className="inline-flex items-center gap-xs">
                      {index > 0 && <ChevronRightIcon className="w-3.5 h-3.5 shrink-0" />}
                      {crumb.href ? (
                        <Link
                          href={crumb.href}
                          className="font-label text-label-md hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
                        >
                          {crumb.label}
                        </Link>
                      ) : (
                        <span
                          className={`font-label text-label-md ${
                            index === breadcrumbs.length - 1
                              ? 'text-on-surface tabular-nums'
                              : ''
                          }`}
                        >
                          {crumb.label}
                        </span>
                      )}
                    </span>
                  ))}
                </nav>

                <div className="flex flex-wrap items-center gap-sm">
                  <h1 className="font-headline text-headline-lg text-on-surface">
                    {title}
                  </h1>
                  {titleBadge}
                </div>
                <p className="font-body text-body-md text-on-surface-variant">
                  {subtitle}
                </p>
              </div>
            </div>

            {headerActions && (
              <div className="flex flex-wrap items-center gap-sm">{headerActions}</div>
            )}
          </div>
        </header>

        {children}
      </div>
    </div>
  );
}
