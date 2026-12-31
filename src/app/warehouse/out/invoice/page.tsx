"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { StepIndicator } from "@/components/shared/step-indicator";
import { InvoiceListPicker } from "@/components/warehouse/invoice-list-picker";
import { usePaginatedList } from "@/hooks/use-paginated-list";
import {
  OutInvoice,
  readOutFlow,
  writeOutFlow,
} from "@/lib/out-flow";

interface InvoicesResponse {
  invoices: OutInvoice[];
  source: "EXTERNAL_API" | "MOCK";
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export default function OutInvoiceStepPage() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const url = `/api/external/invoices?type=SALES&page=${page}&pageSize=${pageSize}&search=${encodeURIComponent(
    debouncedSearch
  )}`;
  const {
    data: invoiceData,
    loading: invoicesLoading,
    error: invoicesError,
    refresh: refreshInvoices,
  } = usePaginatedList<InvoicesResponse>(url);

  const invoices = invoiceData?.invoices ?? [];
  const invoicePagination = invoiceData?.pagination ?? {
    page,
    pageSize,
    total: 0,
    totalPages: 1,
  };

  function pickInvoice(inv: OutInvoice) {
    const existing = readOutFlow("invoice");
    const sameInvoice = existing.invoice?.refNo === inv.refNo;
    writeOutFlow({
      mode: "invoice",
      invoice: inv,
      cart: sameInvoice ? existing.cart : [],
      mechanicId: "",
      mechanicName: "",
      mechanicEmpCode: "",
      notes: "",
    });
    router.push("/warehouse/out/invoice/boxes");
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Against Invoice"
        subtitle="Choose the invoice or order to send stock against."
        backHref="/warehouse/out"
      />

      <StepIndicator
        steps={["Choose invoice", "Pick boxes", "Review & confirm"]}
        current={0}
      />

      <Card className="gap-3 py-4">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="h-4 w-4 text-blue-700" />
            Select invoice / order
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4">
          <InvoiceListPicker
            search={search}
            onSearch={setSearch}
            loading={invoicesLoading}
            error={invoicesError}
            invoices={invoices}
            pagination={invoicePagination}
            onPage={setPage}
            onPageSize={(n) => {
              setPageSize(n);
              setPage(1);
            }}
            onPick={pickInvoice}
            onRefresh={() => void refreshInvoices()}
          />
        </CardContent>
      </Card>
    </div>
  );
}
