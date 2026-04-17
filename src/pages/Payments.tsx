import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { logAudit } from "@/lib/audit";
import AppLayout from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";
import { Phone, RefreshCw, ShieldCheck } from "lucide-react";
import type { Tables } from "@/integrations/supabase/types";

type MpesaSettingsStatus = {
  configured: boolean;
  shortcode: string | null;
  updated_at: string | null;
};

const PaymentsPage = () => {
  const { user, profile } = useAuth();
  const [payments, setPayments] = useState<Tables<"payments">[]>([]);
  const [loading, setLoading] = useState(true);
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsStatus, setSettingsStatus] = useState<MpesaSettingsStatus | null>(null);
  const [consumerKey, setConsumerKey] = useState("");
  const [consumerSecret, setConsumerSecret] = useState("");
  const [shortcode, setShortcode] = useState("");
  const [passkey, setPasskey] = useState("");

  const fetchPayments = async () => {
    if (!user) return;
    const { data } = await supabase
      .from("payments")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    setPayments(data ?? []);
    setLoading(false);
  };

  const fetchSettingsStatus = async () => {
    if (!user) return;
    setSettingsLoading(true);
    const { data, error } = await supabase.rpc("get_clinic_mpesa_settings_status");
    if (error) {
      toast.error(error.message);
      setSettingsLoading(false);
      return;
    }

    setSettingsStatus(data?.[0] ?? { configured: false, shortcode: null, updated_at: null });
    setSettingsLoading(false);
  };

  useEffect(() => {
    void fetchPayments();
    void fetchSettingsStatus();
    // These loaders only depend on the signed-in clinic user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const handleMpesaPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    if (!settingsStatus?.configured) {
      toast.error("Set up this clinic's M-Pesa credentials before sending an STK push.");
      return;
    }

    const amt = parseFloat(amount);
    if (!phone || isNaN(amt) || amt <= 0) {
      toast.error("Enter a valid phone number and amount");
      return;
    }
    setSubmitting(true);
    try {
      const { data, error } = await supabase.functions.invoke("mpesa-stk-push", {
        body: { phone, amount: amt, user_id: user.id },
      });
      if (error) throw error;
      if (data?.ResponseCode === "0") {
        toast.success("STK Push sent! Check your phone to complete payment.");
        await logAudit("M-Pesa STK Push", `KSh ${amt} to ${phone}`);
        setPhone("");
        setAmount("");
        // Refresh after a short delay to show pending payment
        setTimeout(fetchPayments, 2000);
      } else {
        toast.error(data?.errorMessage || data?.ResponseDescription || "M-Pesa request failed");
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to initiate M-Pesa payment";
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    if (!consumerKey.trim() || !consumerSecret.trim() || !shortcode.trim() || !passkey.trim()) {
      toast.error("Enter all M-Pesa credential fields.");
      return;
    }

    setSavingSettings(true);
    const { error } = await supabase.rpc("upsert_clinic_mpesa_settings", {
      p_consumer_key: consumerKey.trim(),
      p_consumer_secret: consumerSecret.trim(),
      p_shortcode: shortcode.trim(),
      p_passkey: passkey.trim(),
    });
    setSavingSettings(false);

    if (error) {
      toast.error(error.message);
      return;
    }

    await logAudit("Updated clinic M-Pesa settings", `Shortcode ${shortcode.trim()} configured for ${profile?.clinic_name || "clinic"}`);
    toast.success("Clinic M-Pesa settings saved.");
    setConsumerKey("");
    setConsumerSecret("");
    setShortcode("");
    setPasskey("");
    fetchSettingsStatus();
  };

  const statusColor = (status: string) => {
    switch (status) {
      case "completed": return "text-green-600 bg-green-100";
      case "pending": return "text-yellow-700 bg-yellow-100";
      case "failed": return "text-red-600 bg-red-100";
      default: return "text-muted-foreground";
    }
  };

  return (
    <AppLayout>
      <div className="space-y-6">
        <h2 className="text-2xl font-bold">Payments</h2>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5" />
              Clinic M-Pesa Settings
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">
              {settingsLoading ? (
                "Checking this clinic's M-Pesa setup..."
              ) : settingsStatus?.configured ? (
                <>
                  <p className="font-medium text-foreground">This clinic is ready for STK push collections.</p>
                  <p>Configured shortcode: {settingsStatus.shortcode || "-"}</p>
                  <p>Last updated: {settingsStatus.updated_at ? new Date(settingsStatus.updated_at).toLocaleString() : "-"}</p>
                </>
              ) : (
                <>
                  <p className="font-medium text-foreground">This clinic has not configured M-Pesa yet.</p>
                  <p>Enter the clinic's own Safaricom credentials below. These are stored server-side and used only for this clinic's STK pushes.</p>
                </>
              )}
            </div>

            <form onSubmit={handleSaveSettings} className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-1">
                <Label>Consumer Key</Label>
                <Input
                  type="password"
                  value={consumerKey}
                  onChange={(e) => setConsumerKey(e.target.value)}
                  placeholder="Enter clinic consumer key"
                />
              </div>
              <div className="md:col-span-1">
                <Label>Consumer Secret</Label>
                <Input
                  type="password"
                  value={consumerSecret}
                  onChange={(e) => setConsumerSecret(e.target.value)}
                  placeholder="Enter clinic consumer secret"
                />
              </div>
              <div>
                <Label>Business Shortcode</Label>
                <Input
                  value={shortcode}
                  onChange={(e) => setShortcode(e.target.value.replace(/\D/g, ""))}
                  placeholder="Enter clinic paybill or till shortcode"
                />
              </div>
              <div>
                <Label>Passkey</Label>
                <Input
                  type="password"
                  value={passkey}
                  onChange={(e) => setPasskey(e.target.value)}
                  placeholder="Enter clinic M-Pesa passkey"
                />
              </div>
              <Button type="submit" className="w-full md:col-span-2" disabled={savingSettings}>
                {savingSettings ? "Saving M-Pesa settings..." : settingsStatus?.configured ? "Update Clinic M-Pesa Settings" : "Save Clinic M-Pesa Settings"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Phone className="h-5 w-5" />
              M-Pesa Payment
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleMpesaPay} className="space-y-4">
              <div>
                <Label>Phone Number</Label>
                <Input
                  placeholder="e.g. 0712345678 or 254712345678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label>Amount (KSh)</Label>
                <Input
                  type="number"
                  min="1"
                  placeholder="e.g. 500"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </div>
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? "Sending STK Push..." : "Pay with M-Pesa"}
              </Button>
            </form>
            <p className="mt-3 text-xs text-muted-foreground">
              A prompt will appear on the customer's phone to authorize payment via this clinic's configured M-Pesa account.
            </p>
          </CardContent>
        </Card>

        {/* Payment History */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-xl font-semibold">Payment History</h3>
          <Button variant="outline" size="sm" onClick={fetchPayments}>
            <RefreshCw className="mr-2 h-4 w-4" /> Refresh
          </Button>
        </div>
        <Card>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex items-center justify-center h-32">
                <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary" />
              </div>
            ) : payments.length === 0 ? (
              <div className="p-6 text-center text-muted-foreground">No payments recorded yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Reference</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {payments.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell>{new Date(p.created_at).toLocaleDateString()}</TableCell>
                        <TableCell className="font-medium">KSh {Number(p.amount).toLocaleString()}</TableCell>
                        <TableCell className="capitalize">{p.method}</TableCell>
                        <TableCell>
                          <span className={`px-2 py-1 rounded-full text-xs font-medium ${statusColor(p.status)}`}>
                            {p.status}
                          </span>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">{p.transaction_reference || "-"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppLayout>
  );
};

export default PaymentsPage;
