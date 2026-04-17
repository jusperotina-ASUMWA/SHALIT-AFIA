import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Bot, Loader2, Send, Sparkles, TrendingUp } from "lucide-react";
import type { Tables } from "@/integrations/supabase/types";
import { getClinicDayKey, getClinicWeekStartKey, getMonthLabel, getTransactionSaleDay, getTransactionSaleMonth, getTransactionSaleYear } from "@/lib/reporting";
import { getDaysUntilExpiry, isExpiredDrug, isExpiringSoonDrug } from "@/lib/inventory";

type Message = {
  id: string;
  role: "assistant" | "user";
  text: string;
};

type AssistantData = {
  drugs: Tables<"drugs">[];
  patients: Tables<"patients">[];
  payments: Tables<"payments">[];
  transactions: Tables<"transactions">[];
};

const quickPrompts = [
  "Give me today's report",
  "What can improve revenue?",
  "Show low-stock and expiry risks",
  "Which items sold best this month?",
];

const formatCurrency = (value: number) => `KSh ${value.toLocaleString()}`;

const ClinicAssistant = () => {
  const { user, profile } = useAuth();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "I can summarize daily operations, highlight stock risks, and suggest revenue improvements. Ask for today's report, best-selling items, profit, payments, or growth ideas.",
    },
  ]);
  const [data, setData] = useState<AssistantData>({
    drugs: [],
    patients: [],
    payments: [],
    transactions: [],
  });
  const messagesViewportRef = useRef<HTMLDivElement | null>(null);

  const loadAssistantData = async (activeUserId: string, cancelledRef: () => boolean) => {
    setLoading(true);
    setError(null);
    try {
      const [drugsRes, patientsRes, paymentsRes, transactionsRes] = await Promise.all([
        supabase.from("drugs").select("*").eq("user_id", activeUserId),
        supabase.from("patients").select("*").eq("user_id", activeUserId),
        supabase.from("payments").select("*").eq("user_id", activeUserId),
        supabase.from("transactions").select("*").eq("user_id", activeUserId),
      ]);

      if (cancelledRef()) return;

      const firstError = [drugsRes.error, patientsRes.error, paymentsRes.error, transactionsRes.error].find(Boolean);
      if (firstError) {
        throw firstError;
      }

      setData({
        drugs: drugsRes.data ?? [],
        patients: patientsRes.data ?? [],
        payments: paymentsRes.data ?? [],
        transactions: transactionsRes.data ?? [],
      });
    } catch (err) {
      if (cancelledRef()) return;
      const message = err instanceof Error ? err.message : "Unable to load clinic data right now.";
      setError(message);
    } finally {
      if (!cancelledRef()) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false;

    loadAssistantData(user.id, () => cancelled);

    return () => {
      cancelled = true;
    };
  }, [open, user]);

  useEffect(() => {
    if (!open) return;
    const viewport = messagesViewportRef.current?.querySelector("[data-radix-scroll-area-viewport]") as HTMLDivElement | null;
    if (!viewport) return;
    viewport.scrollTo({ top: viewport.scrollHeight, behavior: "smooth" });
  }, [messages, loading, error, open]);

  const analytics = useMemo(() => {
    const now = new Date();
    const todayKey = getClinicDayKey(now);
    const weekStartKey = getClinicWeekStartKey(now);
    const currentMonth = now.getMonth() + 1;
    const currentYear = now.getFullYear();

    const todayTransactions = data.transactions.filter((transaction) => getTransactionSaleDay(transaction) === todayKey);
    const weekTransactions = data.transactions.filter((transaction) => transaction.sale_week_start === weekStartKey);
    const monthTransactions = data.transactions.filter(
      (transaction) => getTransactionSaleMonth(transaction) === currentMonth && getTransactionSaleYear(transaction) === currentYear,
    );

    const drugById = new Map(data.drugs.map((drug) => [drug.id, drug] as const));

    const totalSales = (transactions: Tables<"transactions">[]) =>
      transactions.reduce((sum, transaction) => sum + Number(transaction.total_cost), 0);

    const totalProfit = (transactions: Tables<"transactions">[]) =>
      transactions.reduce((sum, transaction) => sum + (Number(transaction.total_cost) - Number(transaction.unit_buying_price ?? 0) * transaction.quantity), 0);

    const byDrug = monthTransactions.reduce<Record<string, { quantity: number; sales: number }>>((acc, transaction) => {
      const drug = transaction.drug_id ? drugById.get(transaction.drug_id) : undefined;
      const key = drug?.name || "Unknown Item";
      if (!acc[key]) acc[key] = { quantity: 0, sales: 0 };
      acc[key].quantity += transaction.quantity;
      acc[key].sales += Number(transaction.total_cost);
      return acc;
    }, {});

    const topSellingItems = Object.entries(byDrug)
      .sort((a, b) => b[1].sales - a[1].sales)
      .slice(0, 3);

    const lowStockItems = data.drugs.filter((drug) => drug.stock_quantity > 0 && drug.stock_quantity <= drug.low_stock_threshold);
    const outOfStockItems = data.drugs.filter((drug) => drug.stock_quantity === 0);
    const expiringItems = data.drugs.filter((drug) => isExpiringSoonDrug(drug) && !isExpiredDrug(drug));
    const expiredItems = data.drugs.filter((drug) => isExpiredDrug(drug));
    const completedPayments = data.payments.filter((payment) => payment.status === "completed");
    const todayPayments = completedPayments.filter((payment) => getClinicDayKey(payment.created_at) === todayKey);
    const pendingPayments = data.payments.filter((payment) => payment.status === "pending");
    const stockRiskTopSellers = analyticsSafeTopOverlap(topSellingItems, lowStockItems, outOfStockItems);
    const expiringStockValue = expiringItems.reduce((sum, drug) => sum + Number(drug.selling_price) * drug.stock_quantity, 0);
    const expiredStockValue = expiredItems.reduce((sum, drug) => sum + Number(drug.selling_price) * drug.stock_quantity, 0);

    return {
      todayKey,
      todayTransactions,
      weekTransactions,
      monthTransactions,
      todaySales: totalSales(todayTransactions),
      weekSales: totalSales(weekTransactions),
      monthSales: totalSales(monthTransactions),
      todayProfit: totalProfit(todayTransactions),
      weekProfit: totalProfit(weekTransactions),
      monthProfit: totalProfit(monthTransactions),
      lowStockItems,
      outOfStockItems,
      expiringItems,
      expiredItems,
      topSellingItems,
      pendingPayments,
      todayPayments: todayPayments.reduce((sum, payment) => sum + Number(payment.amount), 0),
      completedPaymentsTotal: completedPayments.reduce((sum, payment) => sum + Number(payment.amount), 0),
      stockRiskTopSellers,
      expiringStockValue,
      expiredStockValue,
      totalPatients: data.patients.length,
      currentMonthLabel: `${getMonthLabel(currentMonth)} ${currentYear}`,
    };
  }, [data]);

  function analyticsSafeTopOverlap(
    topItems: [string, { quantity: number; sales: number }][],
    lowStockItems: Tables<"drugs">[],
    outOfStockItems: Tables<"drugs">[],
  ) {
    const riskNames = new Set([...lowStockItems, ...outOfStockItems].map((drug) => drug.name));
    return topItems.filter(([name]) => riskNames.has(name));
  }

  const buildTodayReport = () => {
    return [
      `Today's report for ${profile?.clinic_name || "your clinic"} based on recorded activity for ${analytics.todayKey}:`,
      `Sales: ${formatCurrency(analytics.todaySales)} from ${analytics.todayTransactions.length} bill lines.`,
      `Profit: ${formatCurrency(analytics.todayProfit)}.`,
      `Completed payments today: ${formatCurrency(analytics.todayPayments)}.`,
      `Patients in the system: ${analytics.totalPatients}.`,
      analytics.topSellingItems.length > 0
        ? `Top item this month so far: ${analytics.topSellingItems[0][0]} with ${formatCurrency(analytics.topSellingItems[0][1].sales)} in sales.`
        : "No strong top-selling item yet this month.",
    ].join(" ");
  };

  const buildStockRiskReport = () => {
    const lowStock = analytics.lowStockItems.slice(0, 3).map((drug) => `${drug.name} (${drug.stock_quantity} left)`);
    const expiring = analytics.expiringItems
      .slice(0, 3)
      .map((drug) => `${drug.name} (${getDaysUntilExpiry(drug.expiry_date)} days left)`);

    return [
      `Stock risk summary: ${analytics.outOfStockItems.length} out of stock, ${analytics.lowStockItems.length} low-stock, ${analytics.expiringItems.length} expiring soon, and ${analytics.expiredItems.length} expired item(s).`,
      analytics.expiringStockValue > 0 ? `Selling value tied up in expiring stock is about ${formatCurrency(analytics.expiringStockValue)}.` : "No sellable value is currently tied up in soon-to-expire stock.",
      analytics.expiredStockValue > 0 ? `Expired stock already represents about ${formatCurrency(analytics.expiredStockValue)} in lost selling value.` : "No expired stock value is currently recorded.",
      lowStock.length > 0 ? `Low stock to act on first: ${lowStock.join(", ")}.` : "No active low-stock warnings right now.",
      expiring.length > 0 ? `Items nearing expiry: ${expiring.join(", ")}.` : "No items are close to expiry right now.",
    ].join(" ");
  };

  const buildTopItemsReport = () => {
    if (analytics.topSellingItems.length === 0) {
      return `There are no sales recorded yet for ${analytics.currentMonthLabel}.`;
    }

    return [
      `Top-selling items for ${analytics.currentMonthLabel}:`,
      ...analytics.topSellingItems.map(
        ([name, stats], index) => `${index + 1}. ${name} sold ${stats.quantity} unit(s) and generated ${formatCurrency(stats.sales)}.`,
      ),
    ].join(" ");
  };

  const buildImprovementAdvice = () => {
    const advice: string[] = [];

    if (analytics.stockRiskTopSellers.length > 0) {
      advice.push(`Restock ${analytics.stockRiskTopSellers[0][0]} first because it is a strong seller and already in a stock-risk state.`);
    } else if (analytics.outOfStockItems.length > 0) {
      advice.push(`Restock ${analytics.outOfStockItems[0].name} immediately because stockouts can directly block sales.`);
    }

    if (analytics.lowStockItems.length > 0) {
      advice.push(`Plan a reorder for ${analytics.lowStockItems[0].name} before it reaches zero; it is already below threshold.`);
    }

    if (analytics.topSellingItems.length > 0) {
      advice.push(`Keep ${analytics.topSellingItems[0][0]} highly visible and always available because it is your strongest seller right now.`);
    }

    if (analytics.expiringItems.length > 0) {
      advice.push(`Move expiring stock faster with pricing, bundling, or staff reminders because about ${formatCurrency(analytics.expiringStockValue)} is tied up in items nearing expiry.`);
    }

    if (analytics.todaySales < analytics.weekSales / Math.max(1, 7)) {
      advice.push("Today's sales are below this week's average pace, so review whether stock, staffing, or patient flow slowed down.");
    }

    if (analytics.pendingPayments.length > 0) {
      advice.push(`Follow up ${analytics.pendingPayments.length} pending payment(s) so revenue is not delayed unnecessarily.`);
    }

    if (advice.length === 0) {
      advice.push("Keep recording sales consistently so I can give stronger revenue recommendations from your real operating patterns.");
    }

    return `Best revenue improvement ideas: ${advice.join(" ")}`;
  };

  const buildProfitReport = () => {
    return [
      `Profit snapshot: today ${formatCurrency(analytics.todayProfit)}, this week ${formatCurrency(analytics.weekProfit)}, and this month ${formatCurrency(analytics.monthProfit)}.`,
      `Sales snapshot: today ${formatCurrency(analytics.todaySales)}, this week ${formatCurrency(analytics.weekSales)}, and this month ${formatCurrency(analytics.monthSales)}.`,
    ].join(" ");
  };

  const buildPaymentsReport = () => {
    return [
      `Payments summary: ${data.payments.filter((payment) => payment.status === "completed").length} completed payment(s) worth ${formatCurrency(analytics.completedPaymentsTotal)}.`,
      `${analytics.pendingPayments.length} payment(s) are still pending.`,
      `Completed payments today total ${formatCurrency(analytics.todayPayments)}.`,
    ].join(" ");
  };

  const answerPrompt = (prompt: string) => {
    const normalized = prompt.toLowerCase();
    const sections: string[] = [];

    if (normalized.includes("summary") || normalized.includes("report")) {
      sections.push(buildTodayReport());
    }

    if (normalized.includes("today") || normalized.includes("daily report") || normalized.includes("today's report")) {
      sections.push(buildTodayReport());
    }

    if (normalized.includes("low stock") || normalized.includes("expiry") || normalized.includes("expired") || normalized.includes("stock risk")) {
      sections.push(buildStockRiskReport());
    }

    if (normalized.includes("top") || normalized.includes("best") || normalized.includes("sold best") || normalized.includes("best-selling")) {
      sections.push(buildTopItemsReport());
    }

    if (normalized.includes("payment")) {
      sections.push(buildPaymentsReport());
    }

    if (normalized.includes("improve") || normalized.includes("increase") || normalized.includes("growth") || normalized.includes("recommend")) {
      sections.push(buildImprovementAdvice());
    }

    if (normalized.includes("profit") || normalized.includes("revenue") || normalized.includes("sales")) {
      sections.push(buildProfitReport());
    }

    if (sections.length > 0) {
      return Array.from(new Set(sections)).join("\n\n");
    }

    return "I can help with today's report, profit, payments, top-selling items, stock risks, and ways to improve revenue. Try asking: 'Give me today's report' or 'What can improve revenue?'";
  };

  const handlePrompt = (prompt: string) => {
    const trimmed = prompt.trim();
    if (!trimmed) return;

    const userMessage: Message = {
      id: `user-${Date.now()}`,
      role: "user",
      text: trimmed,
    };

    const assistantMessage: Message = {
      id: `assistant-${Date.now() + 1}`,
      role: "assistant",
      text: answerPrompt(trimmed),
    };

    setMessages((current) => [...current, userMessage, assistantMessage]);
    setInput("");
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    handlePrompt(input);
  };

  const handleRetry = () => {
    if (!user) return;
    void loadAssistantData(user.id, () => false);
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          size="icon"
          className="fixed bottom-4 right-4 z-40 h-12 w-12 rounded-full shadow-lg sm:bottom-6 sm:right-6 sm:h-14 sm:w-14"
        >
          <Bot className="h-5 w-5 sm:h-6 sm:w-6" />
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="flex w-full flex-col sm:max-w-xl">
        <SheetHeader>
          <div className="flex items-start gap-3">
            <div className="rounded-2xl bg-primary/15 p-2.5 text-primary sm:p-3">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <SheetTitle className="text-base sm:text-lg">Clinic Assistant</SheetTitle>
              <SheetDescription className="text-xs sm:text-sm">
                Live operational insights for sales, stock, profit, and growth opportunities.
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="mt-4 flex flex-wrap gap-2">
          <Badge variant="outline" className="max-w-full truncate text-[10px] sm:text-xs">{profile?.clinic_name || "Clinic"}</Badge>
          <Badge variant="outline" className="text-[10px] sm:text-xs">{analytics.currentMonthLabel}</Badge>
          <Badge variant="outline" className="gap-1 text-[10px] sm:text-xs">
            <TrendingUp className="h-3.5 w-3.5" />
            Revenue Assistant
          </Badge>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {quickPrompts.map((prompt) => (
            <Button key={prompt} type="button" variant="outline" size="sm" className="max-w-full text-xs sm:text-sm" onClick={() => handlePrompt(prompt)}>
              {prompt}
            </Button>
          ))}
        </div>

        <div className="mt-4 min-h-0 flex-1 rounded-2xl border bg-muted/20">
          <ScrollArea ref={messagesViewportRef} className="h-full p-4">
            <div className="space-y-3">
              {loading ? (
                <div className="flex items-center gap-2 rounded-xl border bg-background px-4 py-3 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading clinic data for analysis...
                </div>
              ) : error ? (
                <div className="space-y-3 rounded-xl border bg-background px-4 py-3 text-sm text-muted-foreground">
                  <p>I couldn't load the latest clinic data. {error}</p>
                  <Button type="button" variant="outline" size="sm" onClick={handleRetry}>
                    Try again
                  </Button>
                </div>
              ) : (
                messages.map((message) => (
                  <div
                    key={message.id}
                    className={`max-w-[94%] rounded-2xl px-3 py-2.5 text-xs leading-5 shadow-sm sm:max-w-[92%] sm:px-4 sm:py-3 sm:text-sm sm:leading-6 ${
                      message.role === "assistant"
                        ? "border bg-background text-foreground"
                        : "ml-auto bg-primary text-primary-foreground"
                   }`}
                  >
                    <div className="whitespace-pre-line">{message.text}</div>
                  </div>
                ))
              )}
            </div>
          </ScrollArea>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 flex gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about sales, stock, profit, or revenue ideas..."
            disabled={loading}
            className="text-sm"
          />
          <Button type="submit" disabled={loading || !input.trim()}>
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
};

export default ClinicAssistant;
