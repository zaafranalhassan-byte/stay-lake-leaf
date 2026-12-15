import { useMemo, useState, useRef, useEffect } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { bookedDays, checkoutForCheckIn } from "@/lib/booking-dates";
import { checkAdmin, listUsers, createViewerUser, deleteManagedUser, setUserAdmin, type ManagedUser } from "@/lib/admin.functions";
import {
  listBookings, upsertBooking, deleteBooking,
  type Booking, type BookingStatus,
} from "@/lib/bookings.functions";
import {
  getSiteContent, saveContentSection, resetContentSection,
  saveMediaSlot, deleteMediaSlot,
  addGalleryImage, updateGalleryImage, deleteGalleryImage,
} from "@/lib/content.functions";
import { uploadMediaFile } from "@/lib/media.functions";
import { DEFAULT_CONTENT, SECTION_KEYS, SECTION_LABELS, MEDIA_SLOTS } from "@/lib/site-content-defaults";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Leaf, LogOut, Loader2, Plus, ChevronLeft, ChevronRight, Pencil, Trash2, Upload, RotateCcw, ArrowUp, ArrowDown, Shield, ShieldOff, UserPlus } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({ meta: [{ title: "Admin — Stay Lake Leaf" }, { name: "description", content: "Manage Stay Lake Leaf reservations and property content." }, { property: "og:title", content: "Admin — Stay Lake Leaf" }, { property: "og:description", content: "Manage Stay Lake Leaf reservations and property content." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: AdminPage,
});

const STATUS_OPTIONS: { value: BookingStatus; label: string }[] = [
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "confirmed", label: "Confirmed" },
  { value: "declined", label: "Declined" },
  { value: "cancelled", label: "Cancelled" },
];

function AdminPage() {
  const navigate = useNavigate();
  const checkAdminFn = useServerFn(checkAdmin);
  const { data: adminCheck, isLoading } = useQuery({
    queryKey: ["is-admin"],
    queryFn: () => checkAdminFn(),
    staleTime: 60_000,
  });

  const signOut = async () => {
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  if (isLoading) {
    return <div className="min-h-screen grid place-items-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  }

  if (!adminCheck?.isAdmin) {
    return (
      <div className="min-h-screen bg-secondary/30">
        <header className="border-b border-border bg-background/90 backdrop-blur sticky top-0 z-30">
          <div className="container-page h-16 flex items-center justify-between">
            <Link to="/" className="flex items-center gap-2 font-display text-lg text-primary">
              <Leaf className="h-5 w-5" /> Lake Leaf
              <span className="text-muted-foreground text-sm font-sans">/ bookings</span>
            </Link>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" asChild><Link to="/">View site</Link></Button>
              <Button variant="ghost" size="sm" onClick={signOut}><LogOut className="h-4 w-4 mr-1.5" /> Sign out</Button>
            </div>
          </div>
        </header>
        <main className="container-page py-8">
          <BookingsPanel canDelete={false} />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-secondary/30">
      <header className="border-b border-border bg-background/90 backdrop-blur sticky top-0 z-30">
        <div className="container-page h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 font-display text-lg text-primary">
            <Leaf className="h-5 w-5" /> Lake Leaf
            <span className="text-muted-foreground text-sm font-sans">/ admin</span>
          </Link>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" asChild><Link to="/">View site</Link></Button>
            <Button variant="ghost" size="sm" onClick={signOut}><LogOut className="h-4 w-4 mr-1.5" /> Sign out</Button>
          </div>
        </div>
      </header>
      <main className="container-page py-8">
        <Tabs defaultValue="bookings" className="space-y-6">
          <TabsList>
            <TabsTrigger value="bookings">Bookings</TabsTrigger>
            <TabsTrigger value="content">Content</TabsTrigger>
            <TabsTrigger value="media">Images</TabsTrigger>
            <TabsTrigger value="gallery">Gallery</TabsTrigger>
            <TabsTrigger value="users">Users</TabsTrigger>
          </TabsList>
          <TabsContent value="bookings"><BookingsPanel /></TabsContent>
          <TabsContent value="content"><ContentPanel /></TabsContent>
          <TabsContent value="media"><MediaPanel /></TabsContent>
          <TabsContent value="gallery"><GalleryPanel /></TabsContent>
          <TabsContent value="users"><UsersPanel /></TabsContent>
        </Tabs>
      </main>
    </div>
  );
}

/* ================= BOOKINGS ================= */

type FormState = {
  id?: string;
  guest_name: string;
  total_guests: number;
  check_in: string;
  check_out: string;
  phone: string;
  notes: string;
  cost: string;
  status: BookingStatus;
};

const pad = (n: number) => String(n).padStart(2, "0");
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : v);
const formatStay = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const localDayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const emptyForm = (dayIso?: string): FormState => {
  const base = dayIso ? new Date(dayIso + "T15:00:00") : (() => { const n = new Date(); n.setHours(15, 0, 0, 0); return n; })();
  const out = new Date(base); out.setDate(out.getDate() + 1); out.setHours(11, 0, 0, 0);
  return { guest_name: "", total_guests: 2, check_in: toLocalInput(base.toISOString()), check_out: toLocalInput(out.toISOString()), phone: "", notes: "", cost: "", status: "confirmed" };
};

function BookingsPanel({ canDelete = true }: { canDelete?: boolean } = {}) {
  const qc = useQueryClient();
  const listFn = useServerFn(listBookings);
  const upsertFn = useServerFn(upsertBooking);
  const deleteFn = useServerFn(deleteBooking);

  const { data: bookings = [], isLoading } = useQuery({ queryKey: ["bookings"], queryFn: () => listFn() });

  const [monthOffset, setMonthOffset] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [showAllMonths, setShowAllMonths] = useState(false);

  const today = useMemo(() => new Date(), []);
  const view = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
  const monthLabel = view.toLocaleString("en-US", { month: "long", year: "numeric" });
  const viewKey = `${view.getFullYear()}-${String(view.getMonth() + 1).padStart(2, "0")}`;
  const daysInMonth = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const firstWeekday = view.getDay();

  const filteredBookings = useMemo(() => {
    if (showAllMonths) return bookings;
    // Include any booking whose stay overlaps the visible month
    const monthStart = new Date(view.getFullYear(), view.getMonth(), 1);
    const monthEnd = new Date(view.getFullYear(), view.getMonth() + 1, 1);
    return bookings.filter((b) => new Date(b.check_in) < monthEnd && (new Date(b.check_out) > monthStart || (new Date(b.check_in).getTime() === new Date(b.check_out).getTime() && new Date(b.check_in) >= monthStart)));
  }, [bookings, showAllMonths, viewKey]);

  const cells: (string | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${view.getFullYear()}-${String(view.getMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push(iso);
  }

  const bookingsByDay = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of bookings) {
      for (const cursor of bookedDays(b.check_in, b.check_out)) {
        const key = localDayKey(cursor);
        const arr = map.get(key) ?? [];
        arr.push(b);
        map.set(key, arr);
      }
    }
    return map;
  }, [bookings]);

  const openNew = (dayIso?: string) => { setForm(emptyForm(dayIso)); setDialogOpen(true); };
  const openEdit = (b: Booking) => {
    setForm({
      id: b.id, guest_name: b.guest_name, total_guests: b.total_guests,
      check_in: toLocalInput(b.check_in), check_out: toLocalInput(b.check_out),
      phone: b.phone ?? "", notes: b.notes ?? "",
      cost: b.cost != null ? String(b.cost) : "",
      status: b.status,
    });
    setDialogOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const trimmed = form.cost.trim();
      const cost = trimmed === "" ? null : Number(trimmed);
      if (cost != null && (!Number.isFinite(cost) || cost < 0)) throw new Error("Cost must be a positive number");
      await upsertFn({ data: { ...form, check_in: fromLocalInput(form.check_in), check_out: fromLocalInput(form.check_out), cost } });
    },
    onSuccess: () => { toast.success(form.id ? "Booking updated" : "Booking added"); qc.invalidateQueries({ queryKey: ["bookings"] }); setDialogOpen(false); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => { await deleteFn({ data: { id } }); },
    onSuccess: () => { toast.success("Booking removed"); qc.invalidateQueries({ queryKey: ["bookings"] }); setDialogOpen(false); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Delete failed"),
  });

  if (isLoading) return <div className="grid place-items-center py-20"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl">Availability & bookings</h2>
          <p className="text-sm text-muted-foreground mt-1">Add each reservation so the public availability calendar stays accurate.</p>
        </div>
        <Button onClick={() => openNew()}><Plus className="h-4 w-4 mr-1.5" /> New booking</Button>
      </div>

      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <Button variant="outline" size="icon" onClick={() => setMonthOffset((m) => m - 1)}><ChevronLeft className="h-4 w-4" /></Button>
          <h3 className="font-display text-lg">{monthLabel}</h3>
          <Button variant="outline" size="icon" onClick={() => setMonthOffset((m) => m + 1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-xs uppercase tracking-widest text-muted-foreground text-center mb-2">
          {["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map((d) => <div key={d} className="py-1">{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((iso, i) => {
            if (!iso) return <div key={i} className="min-h-[80px]" />;
            const day = Number(iso.slice(8, 10));
            const dayBookings = bookingsByDay.get(iso) ?? [];
            return (
              <button key={i} onClick={() => (dayBookings[0] ? openEdit(dayBookings[0]) : openNew(iso))}
                className="min-h-[80px] rounded-md border border-border p-1.5 text-left hover:border-primary transition-colors bg-background">
                <div className="text-xs font-semibold text-muted-foreground">{day}</div>
                <div className="mt-1 space-y-0.5">
                  {dayBookings.slice(0, 3).map((b) => (
                    <div key={b.id} className={`text-[10px] leading-tight truncate rounded px-1 py-0.5 ${
                      b.status === "cancelled" || b.status === "declined" ? "bg-muted text-muted-foreground line-through"
                        : b.status === "confirmed" ? "bg-primary/15 text-primary" : "bg-accent text-accent-foreground"
                    }`}>{b.guest_name} ({b.total_guests})</div>
                  ))}
                  {dayBookings.length > 3 && <div className="text-[10px] text-muted-foreground">+{dayBookings.length - 3} more</div>}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="font-display text-lg">Bookings — {showAllMonths ? "all months" : monthLabel}</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {showAllMonths ? "Showing every booking." : "Synced with the calendar above. Use the arrows to change month."}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setShowAllMonths((v) => !v)}>
            {showAllMonths ? "Show current month" : "Show all months"}
          </Button>
        </div>
        {filteredBookings.length === 0 ? (
          <p className="text-sm text-muted-foreground">No bookings for this month.</p>
        ) : (
          <div className="divide-y divide-border">
            {filteredBookings.map((b) => (
              <div key={b.id} className="py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-medium truncate">{b.guest_name}</p>
                    <Badge variant={b.status === "cancelled" || b.status === "declined" ? "outline" : b.status === "confirmed" ? "default" : "secondary"}>{b.status}</Badge>
                    {b.cost != null && <Badge variant="outline">৳{Number(b.cost).toLocaleString()}</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">{formatStay(b.check_in)} → {formatStay(b.check_out)} · {b.total_guests} guest{b.total_guests !== 1 ? "s" : ""}{b.phone ? ` · ${b.phone}` : ""}</p>
                  {b.notes && <p className="text-sm text-muted-foreground mt-1 whitespace-pre-wrap">{b.notes}</p>}
                </div>
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon" onClick={() => openEdit(b)}><Pencil className="h-4 w-4" /></Button>
                  {canDelete && <Button variant="ghost" size="icon" onClick={() => { if (confirm("Delete this booking?")) deleteMutation.mutate(b.id); }}><Trash2 className="h-4 w-4" /></Button>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{form.id ? "Edit booking" : "New booking"}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><Label>Guest name</Label><Input value={form.guest_name} onChange={(e) => setForm({ ...form, guest_name: e.target.value })} maxLength={200} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Check-in</Label><Input type="datetime-local" value={form.check_in} onChange={(e) => setForm({ ...form, check_in: e.target.value, check_out: checkoutForCheckIn(e.target.value, form.check_out) })} /></div>
              <div><Label>Check-out</Label><Input type="datetime-local" min={form.check_in} value={form.check_out} onChange={(e) => setForm({ ...form, check_out: e.target.value })} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Total guests</Label><Input type="number" min={1} value={form.total_guests} onChange={(e) => setForm({ ...form, total_guests: Number(e.target.value) })} /></div>
              <div><Label>Status</Label>
                <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v as BookingStatus })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{STATUS_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Phone (optional)</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
              <div><Label>Cost (optional)</Label><Input type="number" min={0} step="0.01" placeholder="e.g. 12000" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} /></div>
            </div>
            <div><Label>Notes (optional)</Label><Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={3} /></div>
          </div>
          <DialogFooter className="gap-2">
            {form.id && canDelete && (
              <Button variant="outline" onClick={() => { if (confirm("Delete this booking?")) deleteMutation.mutate(form.id!); }} disabled={deleteMutation.isPending}>
                <Trash2 className="h-4 w-4 mr-1.5" /> Delete
              </Button>
            )}
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
              {form.id ? "Save changes" : "Add booking"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ================= CONTENT EDITOR (form fields) ================= */

const SECTION_MEDIA: Record<string, string[]> = {
  hero: ["hero"],
  journey: ["journey"],
  accommodation: ["bedroom", "exterior", "rooftop"],
};

const KEY_LABELS: Record<string, string> = {
  eyebrow: "Eyebrow (small label)",
  title: "Title",
  title_prefix: "Title (before italic)",
  title_italic: "Title (italic word)",
  title_suffix: "Title (after italic)",
  subtitle: "Subtitle",
  body: "Body text",
  primary_cta: "Primary button",
  secondary_cta: "Secondary button",
  cta: "Button label",
  whatsapp_number: "WhatsApp number",
  whatsapp_message: "WhatsApp message",
  location: "Location",
  brand: "Brand name",
  tagline: "Tagline",
  footer_note: "Footer note",
  label: "Label",
  icon: "Icon name (lucide)",
  text: "Text",
  q: "Question",
  a: "Answer",
  who: "Author",
  name: "Name",
  desc: "Description",
  slot: "Image slot",
  caption: "Caption",
  alt: "Alt text",
};

function prettify(key: string) {
  return KEY_LABELS[key] ?? key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function ContentPanel() {
  const qc = useQueryClient();
  const getFn = useServerFn(getSiteContent);
  const saveFn = useServerFn(saveContentSection);
  const resetFn = useServerFn(resetContentSection);

  const { data: bundle, isLoading } = useQuery({ queryKey: ["site-content-admin"], queryFn: () => getFn() });
  const [section, setSection] = useState<string>(SECTION_KEYS[0]);
  const [draft, setDraft] = useState<any>(null);

  useEffect(() => {
    if (!bundle) return;
    const current = bundle.content[section] ?? (DEFAULT_CONTENT as any)[section] ?? {};
    setDraft(JSON.parse(JSON.stringify(current)));
  }, [section, bundle]);

  const saveMut = useMutation({
    mutationFn: async () => { await saveFn({ data: { section, data: draft } }); },
    onSuccess: () => { toast.success("Section saved"); qc.invalidateQueries({ queryKey: ["site-content-admin"] }); qc.invalidateQueries({ queryKey: ["site-content-public"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });

  const resetMut = useMutation({
    mutationFn: async () => { await resetFn({ data: { section } }); },
    onSuccess: () => {
      toast.success("Reset to default");
      const def = (DEFAULT_CONTENT as any)[section] ?? {};
      setDraft(JSON.parse(JSON.stringify(def)));
      qc.invalidateQueries({ queryKey: ["site-content-admin"] });
      qc.invalidateQueries({ queryKey: ["site-content-public"] });
    },
  });

  if (isLoading || draft === null || !bundle) return <div className="grid place-items-center py-20"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>;

  const relatedSlots = SECTION_MEDIA[section] ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl">Site content</h2>
        <p className="text-sm text-muted-foreground mt-1">Every section on the landing page. Edit the fields, save, and it goes live.</p>
      </div>
      <Card className="p-6 space-y-6">
        <div className="flex flex-wrap gap-3 items-end justify-between">
          <div className="min-w-[240px]">
            <Label>Section</Label>
            <Select value={section} onValueChange={setSection}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {SECTION_KEYS.map((k) => (
                  <SelectItem key={k} value={k}>{SECTION_LABELS[k] ?? k}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => { if (confirm("Reset this section to defaults?")) resetMut.mutate(); }} disabled={resetMut.isPending}>
              <RotateCcw className="h-4 w-4 mr-1.5" /> Reset
            </Button>
            <Button onClick={() => saveMut.mutate()} disabled={saveMut.isPending}>
              {saveMut.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />} Save section
            </Button>
          </div>
        </div>

        {relatedSlots.length > 0 && (
          <div className="rounded-lg border border-border/70 p-4 bg-secondary/30 space-y-3">
            <p className="text-xs uppercase tracking-widest text-muted-foreground">Section images</p>
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3">
              {relatedSlots.map((slot) => <InlineSlotUploader key={slot} slot={slot} bundle={bundle} />)}
            </div>
          </div>
        )}

        <FieldEditor value={draft} onChange={setDraft} bundle={bundle} />
      </Card>
    </div>
  );
}

type BundleLike = { media: Record<string, { url: string; alt?: string }> };

function FieldEditor({ value, onChange, bundle, keyHint }: {
  value: any; onChange: (v: any) => void; bundle: BundleLike; keyHint?: string;
}) {
  if (Array.isArray(value)) {
    return (
      <div className="space-y-3">
        {value.map((item, i) => (
          <div key={i} className="rounded-md border border-border p-3 bg-background">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs uppercase tracking-widest text-muted-foreground">Item {i + 1}</span>
              <Button size="icon" variant="ghost" onClick={() => {
                const next = value.slice(); next.splice(i, 1); onChange(next);
              }}><Trash2 className="h-3.5 w-3.5" /></Button>
            </div>
            <FieldEditor value={item} bundle={bundle}
              onChange={(v) => { const next = value.slice(); next[i] = v; onChange(next); }} />
          </div>
        ))}
        <Button size="sm" variant="outline" onClick={() => {
          const template = value[0];
          let blank: any = "";
          if (template && typeof template === "object" && !Array.isArray(template)) {
            blank = Object.fromEntries(Object.keys(template).map((k) => [k, typeof (template as any)[k] === "number" ? 0 : Array.isArray((template as any)[k]) ? [] : ""]));
          } else if (typeof template === "number") blank = 0;
          onChange([...value, blank]);
        }}><Plus className="h-3.5 w-3.5 mr-1.5" /> Add item</Button>
      </div>
    );
  }

  if (value && typeof value === "object") {
    return (
      <div className="space-y-4">
        {Object.entries(value).map(([k, v]) => (
          <div key={k}>
            <Label className="mb-1.5 block">{prettify(k)}</Label>
            <FieldEditor value={v} bundle={bundle} keyHint={k}
              onChange={(nv) => onChange({ ...value, [k]: nv })} />
          </div>
        ))}
      </div>
    );
  }

  if (typeof value === "number") {
    return <Input type="number" value={value} onChange={(e) => onChange(Number(e.target.value))} />;
  }
  if (typeof value === "boolean") {
    return <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />;
  }

  const str = value == null ? "" : String(value);
  const isSlotField = keyHint === "slot";
  const multiline = str.length > 80 || str.includes("\n") || keyHint === "body" || keyHint === "a" || keyHint === "desc" || keyHint === "subtitle";

  return (
    <div className="space-y-1.5">
      <div className="flex gap-2 items-start">
        {multiline
          ? <Textarea value={str} onChange={(e) => onChange(e.target.value)} rows={3} className="flex-1" />
          : <Input value={str} onChange={(e) => onChange(e.target.value)} className="flex-1" />}
        {isSlotField && str && <InlineSlotUploader slot={str} bundle={bundle} compact />}
      </div>
      {isSlotField && str && (
        <p className="text-[11px] text-muted-foreground">Image for slot “{str}”. Upload replaces the current photo.</p>
      )}
    </div>
  );
}

function InlineSlotUploader({ slot, bundle, compact }: { slot: string; bundle: BundleLike; compact?: boolean }) {
  const qc = useQueryClient();
  const saveFn = useServerFn(saveMediaSlot);
  const inputRef = useRef<HTMLInputElement>(null);
  const current = bundle.media[slot];

  const mut = useMutation({
    mutationFn: async (file: File) => {
      const url = await uploadToBucket(file, slot);
      await saveFn({ data: { slot, url } });
    },
    onSuccess: () => { toast.success(`Image “${slot}” updated`); qc.invalidateQueries({ queryKey: ["site-content-admin"] }); qc.invalidateQueries({ queryKey: ["site-content-public"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Upload failed"),
  });

  if (compact) {
    return (
      <>
        <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={(e) => {
          const f = e.target.files?.[0]; if (f) mut.mutate(f); e.target.value = "";
        }} />
        <Button type="button" size="icon" variant="outline" onClick={() => inputRef.current?.click()} disabled={mut.isPending} title={`Upload image for ${slot}`}>
          {mut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
        </Button>
      </>
    );
  }

  return (
    <div className="rounded-md border border-border bg-background overflow-hidden">
      <div className="aspect-[4/3] bg-secondary grid place-items-center">
        {current?.url ? <img src={current.url} alt={slot} className="w-full h-full object-cover" /> : <span className="text-[10px] text-muted-foreground">No image</span>}
      </div>
      <div className="p-2 flex items-center justify-between gap-2">
        <span className="text-xs truncate">{slot}</span>
        <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={(e) => {
          const f = e.target.files?.[0]; if (f) mut.mutate(f); e.target.value = "";
        }} />
        <Button size="sm" variant="outline" onClick={() => inputRef.current?.click()} disabled={mut.isPending}>
          {mut.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  );
}

/* ================= MEDIA UPLOADER ================= */

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected file"));
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

async function uploadToBucket(file: File, prefix: string): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose an image file");
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("Image is too large (max 10 MB)");
  const base64 = await fileToBase64(file);
  const res = await uploadMediaFile({
    data: { prefix, contentType: file.type || "image/jpeg", base64 },
  });
  return res.url;
}

function MediaPanel() {
  const qc = useQueryClient();
  const getFn = useServerFn(getSiteContent);
  const saveFn = useServerFn(saveMediaSlot);
  const delFn = useServerFn(deleteMediaSlot);

  const { data: bundle, isLoading } = useQuery({ queryKey: ["site-content-admin"], queryFn: () => getFn() });

  const uploadMut = useMutation({
    mutationFn: async ({ slot, file }: { slot: string; file: File }) => {
      const url = await uploadToBucket(file, slot);
      await saveFn({ data: { slot, url } });
    },
    onSuccess: () => { toast.success("Image updated"); qc.invalidateQueries({ queryKey: ["site-content-admin"] }); qc.invalidateQueries({ queryKey: ["site-content-public"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Upload failed"),
  });
  const delMut = useMutation({
    mutationFn: async (slot: string) => { await delFn({ data: { slot } }); },
    onSuccess: () => { toast.success("Image removed"); qc.invalidateQueries({ queryKey: ["site-content-admin"] }); qc.invalidateQueries({ queryKey: ["site-content-public"] }); },
  });

  if (isLoading) return <div className="grid place-items-center py-20"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl">Site images</h2>
        <p className="text-sm text-muted-foreground mt-1">Upload a new photo for any named slot. Falls back to the built-in image if empty.</p>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {MEDIA_SLOTS.map((s) => {
          const current = bundle?.media[s.slot];
          return <MediaSlotCard key={s.slot} slot={s.slot} label={s.label} url={current?.url}
            onUpload={(file) => uploadMut.mutate({ slot: s.slot, file })}
            onDelete={() => { if (confirm("Remove this image? Falls back to default.")) delMut.mutate(s.slot); }}
            uploading={uploadMut.isPending} />;
        })}
      </div>
    </div>
  );
}

function MediaSlotCard({ slot, label, url, onUpload, onDelete, uploading }: {
  slot: string; label: string; url?: string; onUpload: (f: File) => void; onDelete: () => void; uploading: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <Card className="overflow-hidden">
      <div className="aspect-[4/3] bg-secondary/60 grid place-items-center relative">
        {url ? <img src={url} alt={label} className="h-full w-full object-cover" /> : <span className="text-xs text-muted-foreground">No custom image</span>}
      </div>
      <div className="p-4 space-y-2">
        <div>
          <p className="font-medium text-sm">{label}</p>
          <p className="text-[10px] text-muted-foreground uppercase tracking-widest">slot: {slot}</p>
        </div>
        <div className="flex gap-2">
          <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={(e) => {
            const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = "";
          }} />
          <Button size="sm" variant="outline" className="flex-1" onClick={() => inputRef.current?.click()} disabled={uploading}>
            <Upload className="h-3.5 w-3.5 mr-1.5" /> Upload
          </Button>
          {url && <Button size="sm" variant="ghost" onClick={onDelete}><Trash2 className="h-3.5 w-3.5" /></Button>}
        </div>
      </div>
    </Card>
  );
}

/* ================= GALLERY MANAGER ================= */

function GalleryPanel() {
  const qc = useQueryClient();
  const getFn = useServerFn(getSiteContent);
  const addFn = useServerFn(addGalleryImage);
  const updFn = useServerFn(updateGalleryImage);
  const delFn = useServerFn(deleteGalleryImage);

  const { data: bundle, isLoading } = useQuery({ queryKey: ["site-content-admin"], queryFn: () => getFn() });
  const gallery = bundle?.gallery ?? [];
  const inputRef = useRef<HTMLInputElement>(null);

  const uploadMut = useMutation({
    mutationFn: async (files: File[]) => {
      for (const file of files) {
        const url = await uploadToBucket(file, "gallery");
        await addFn({ data: { url } });
      }
    },
    onSuccess: () => { toast.success("Added to gallery"); qc.invalidateQueries({ queryKey: ["site-content-admin"] }); qc.invalidateQueries({ queryKey: ["site-content-public"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Upload failed"),
  });

  const delMut = useMutation({
    mutationFn: async (id: string) => { await delFn({ data: { id } }); },
    onSuccess: () => { toast.success("Removed"); qc.invalidateQueries({ queryKey: ["site-content-admin"] }); qc.invalidateQueries({ queryKey: ["site-content-public"] }); },
  });

  const moveMut = useMutation({
    mutationFn: async ({ id, sort_order }: { id: string; sort_order: number }) => { await updFn({ data: { id, sort_order } }); },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["site-content-admin"] }); qc.invalidateQueries({ queryKey: ["site-content-public"] }); },
  });

  const move = (idx: number, dir: -1 | 1) => {
    const target = gallery[idx + dir]; const item = gallery[idx];
    if (!target || !item) return;
    moveMut.mutate({ id: item.id, sort_order: target.sort_order });
    moveMut.mutate({ id: target.id, sort_order: item.sort_order });
  };

  if (isLoading) return <div className="grid place-items-center py-20"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl">Gallery</h2>
          <p className="text-sm text-muted-foreground mt-1">Photos shown in the Gallery section and on /gallery. Drag order with the arrows.</p>
        </div>
        <input ref={inputRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => {
          const files = Array.from(e.target.files ?? []); if (files.length) uploadMut.mutate(files); e.target.value = "";
        }} />
        <Button onClick={() => inputRef.current?.click()} disabled={uploadMut.isPending}>
          {uploadMut.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Plus className="h-4 w-4 mr-1.5" />} Add photos
        </Button>
      </div>

      {gallery.length === 0 ? (
        <Card className="p-10 text-center text-sm text-muted-foreground">No photos yet. The public gallery falls back to the built-in shots until you add your own.</Card>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {gallery.map((g, i) => (
            <Card key={g.id} className="overflow-hidden group relative">
              <img src={g.url} alt={g.caption ?? ""} className="w-full aspect-square object-cover" />
              <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition flex items-end p-2 gap-1">
                <Button size="icon" variant="secondary" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp className="h-4 w-4" /></Button>
                <Button size="icon" variant="secondary" onClick={() => move(i, 1)} disabled={i === gallery.length - 1}><ArrowDown className="h-4 w-4" /></Button>
                <Button size="icon" variant="destructive" className="ml-auto" onClick={() => { if (confirm("Remove photo?")) delMut.mutate(g.id); }}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function ViewerBookings({ onSignOut }: { onSignOut: () => void }) {
  const listFn = useServerFn(listBookings);
  const { data: bookings = [], isLoading } = useQuery({
    queryKey: ["bookings-viewer"],
    queryFn: () => listFn(),
    staleTime: 30_000,
  });

  const [monthOffset, setMonthOffset] = useState(0);
  const [showAllMonths, setShowAllMonths] = useState(false);

  const today = useMemo(() => new Date(), []);
  const view = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
  const monthLabel = view.toLocaleString("en-US", { month: "long", year: "numeric" });
  const viewKey = `${view.getFullYear()}-${String(view.getMonth() + 1).padStart(2, "0")}`;
  const daysInMonth = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const firstWeekday = view.getDay();

  const filteredBookings = useMemo(() => {
    if (showAllMonths) return bookings;
    const monthStart = new Date(view.getFullYear(), view.getMonth(), 1);
    const monthEnd = new Date(view.getFullYear(), view.getMonth() + 1, 1);
    return bookings.filter((b) => new Date(b.check_in) < monthEnd && (new Date(b.check_out) > monthStart || (new Date(b.check_in).getTime() === new Date(b.check_out).getTime() && new Date(b.check_in) >= monthStart)));
  }, [bookings, showAllMonths, viewKey]);

  const cells: (string | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${view.getFullYear()}-${String(view.getMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push(iso);
  }

  const bookingsByDay = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of bookings) {
      for (const d of bookedDays(b.check_in, b.check_out)) {
        const key = localDayKey(d);
        const arr = map.get(key) ?? [];
        arr.push(b);
        map.set(key, arr);
      }
    }
    return map;
  }, [bookings]);

  return (
    <div className="min-h-screen bg-secondary/30">
      <header className="border-b border-border bg-background/90 backdrop-blur sticky top-0 z-30">
        <div className="container-page h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 font-display text-lg text-primary">
            <Leaf className="h-5 w-5" /> Lake Leaf
          </Link>
          <Button variant="outline" size="sm" onClick={onSignOut}>
            <LogOut className="h-4 w-4 mr-2" /> Sign out
          </Button>
        </div>
      </header>
      <main className="container-page py-10 space-y-6">
        <div>
          <h1 className="text-2xl font-display font-medium">Booking slots</h1>
          <p className="text-sm text-muted-foreground mt-1">Read-only view of upcoming and past reservations.</p>
        </div>

        {isLoading ? (
          <div className="grid place-items-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
        ) : (
          <>
            <Card className="p-6">
              <div className="flex items-center justify-between mb-4">
                <Button variant="outline" size="icon" onClick={() => setMonthOffset((m) => m - 1)}><ChevronLeft className="h-4 w-4" /></Button>
                <h3 className="font-display text-lg">{monthLabel}</h3>
                <Button variant="outline" size="icon" onClick={() => setMonthOffset((m) => m + 1)}><ChevronRight className="h-4 w-4" /></Button>
              </div>
              <div className="grid grid-cols-7 gap-1 text-xs uppercase tracking-widest text-muted-foreground text-center mb-2">
                {["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map((d) => <div key={d} className="py-1">{d}</div>)}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {cells.map((iso, i) => {
                  if (!iso) return <div key={i} className="min-h-[80px]" />;
                  const day = Number(iso.slice(8, 10));
                  const dayBookings = bookingsByDay.get(iso) ?? [];
                  return (
                    <div key={i} className="min-h-[80px] rounded-md border border-border p-1.5 text-left bg-background">
                      <div className="text-xs font-semibold text-muted-foreground">{day}</div>
                      <div className="mt-1 space-y-0.5">
                        {dayBookings.slice(0, 3).map((b) => (
                          <div key={b.id} className={`text-[10px] leading-tight truncate rounded px-1 py-0.5 ${
                            b.status === "cancelled" || b.status === "declined" ? "bg-muted text-muted-foreground line-through"
                              : b.status === "confirmed" ? "bg-primary/15 text-primary" : "bg-accent text-accent-foreground"
                          }`}>{b.guest_name} ({b.total_guests})</div>
                        ))}
                        {dayBookings.length > 3 && <div className="text-[10px] text-muted-foreground">+{dayBookings.length - 3} more</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card className="p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div>
                  <h3 className="font-display text-lg">Bookings — {showAllMonths ? "all months" : monthLabel}</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {showAllMonths ? "Showing every booking." : "Synced with the calendar above."}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => setShowAllMonths((v) => !v)}>
                  {showAllMonths ? "Show current month" : "Show all months"}
                </Button>
              </div>
              {filteredBookings.length === 0 ? (
                <p className="text-sm text-muted-foreground">No bookings for this month.</p>
              ) : (
                <div className="grid gap-3">
                  {filteredBookings.map((b) => (
                    <div key={b.id} className="p-4 rounded-md border border-border flex flex-wrap items-center justify-between gap-4 bg-background">
                      <div>
                        <div className="font-medium">{b.guest_name}</div>
                        <div className="text-sm text-muted-foreground mt-0.5">
                          {b.check_in} → {b.check_out} · {b.total_guests} guest{b.total_guests === 1 ? "" : "s"}
                        </div>
                        {b.notes && <div className="text-sm text-muted-foreground mt-1">{b.notes}</div>}
                      </div>
                      <Badge variant="secondary" className="capitalize">{b.status}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}
      </main>
    </div>
  );
}

/* ================= USERS ================= */

function UsersPanel() {
  const qc = useQueryClient();
  const listFn = useServerFn(listUsers);
  const createFn = useServerFn(createViewerUser);
  const deleteFn = useServerFn(deleteManagedUser);
  const setAdminFn = useServerFn(setUserAdmin);

  const { data: users = [], isLoading } = useQuery({ queryKey: ["managed-users"], queryFn: () => listFn() });

  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState({ email: "", password: "", full_name: "", is_admin: false });

  const createMut = useMutation({
    mutationFn: async () => { await createFn({ data: form }); },
    onSuccess: () => {
      toast.success("User added");
      setDialogOpen(false);
      setForm({ email: "", password: "", full_name: "", is_admin: false });
      qc.invalidateQueries({ queryKey: ["managed-users"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to add user"),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => { await deleteFn({ data: { id } }); },
    onSuccess: () => { toast.success("User removed"); qc.invalidateQueries({ queryKey: ["managed-users"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const roleMut = useMutation({
    mutationFn: async (v: { id: string; is_admin: boolean }) => { await setAdminFn({ data: v }); },
    onSuccess: () => { toast.success("Role updated"); qc.invalidateQueries({ queryKey: ["managed-users"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  if (isLoading) return <div className="grid place-items-center py-20"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl">Users & access</h2>
          <p className="text-sm text-muted-foreground mt-1">Add users who can sign in to view, create, and edit bookings. Toggle Admin to give full access.</p>
        </div>
        <Button onClick={() => setDialogOpen(true)}><UserPlus className="h-4 w-4 mr-1.5" /> Add user</Button>
      </div>

      <Card className="p-6">
        {users.length === 0 ? (
          <p className="text-sm text-muted-foreground">No users yet.</p>
        ) : (
          <div className="divide-y divide-border">
            {users.map((u: ManagedUser) => (
              <div key={u.id} className="py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-medium truncate">{u.email ?? "(no email)"}</p>
                    <Badge variant={u.is_admin ? "default" : "secondary"}>
                      {u.is_admin ? <><Shield className="h-3 w-3 mr-1" />Admin</> : <>Viewer</>}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">Added {new Date(u.created_at).toLocaleDateString()}</p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2">
                    <Label className="text-xs text-muted-foreground">Admin</Label>
                    <Switch
                      checked={u.is_admin}
                      onCheckedChange={(v) => roleMut.mutate({ id: u.id, is_admin: v })}
                      disabled={roleMut.isPending}
                    />
                  </div>
                  <Button variant="ghost" size="icon" onClick={() => { if (confirm(`Delete ${u.email}?`)) deleteMut.mutate(u.id); }}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Add user</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div><Label>Email</Label><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div><Label>Full name (optional)</Label><Input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
            <div>
              <Label>Temporary password</Label>
              <Input type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="Min 8 characters" />
              <p className="text-xs text-muted-foreground mt-1">Share this with the user so they can sign in.</p>
            </div>
            <div className="flex items-center justify-between rounded-md border border-border p-3">
              <div>
                <Label className="text-sm">Grant admin access</Label>
                <p className="text-xs text-muted-foreground">Off = user (can view, create, and edit bookings; cannot delete)</p>
              </div>
              <Switch checked={form.is_admin} onCheckedChange={(v) => setForm({ ...form, is_admin: v })} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => createMut.mutate()} disabled={createMut.isPending}>
              {createMut.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />} Add user
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

