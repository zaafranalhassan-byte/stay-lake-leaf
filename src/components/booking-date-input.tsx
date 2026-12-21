import { useState } from "react";
import { CalendarIcon } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { calendarDate, formatDhakaDate } from "@/lib/booking-dates";

export function BookingDateInput({ label, value, min, onChange }: {
  label: string;
  value: string;
  min?: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const dateKey = value.slice(0, 10);
  const time = value.slice(11, 16);
  const id = label.toLowerCase().replace(/\s/g, "-");
  const change = (next: string) => onChange(min && next < min ? min : next);
  return (
    <div className="space-y-2 min-w-0">
      <Label htmlFor={`${id}-date`}>{label}</Label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button id={`${id}-date`} type="button" variant="outline" aria-label={`${label} date`} className="w-full justify-start font-normal">
            <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
            {value ? formatDhakaDate(value) : "dd/mm/yyyy"}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0 pointer-events-auto" align="start">
          <Calendar mode="single" selected={value ? calendarDate(value) : undefined} defaultMonth={value ? calendarDate(value) : undefined}
            disabled={min ? { before: calendarDate(min) } : undefined}
            onSelect={(date) => {
              if (!date) return;
              const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
              change(`${key}T${time || "11:00"}`);
              setOpen(false);
            }} className="pointer-events-auto" />
        </PopoverContent>
      </Popover>
      <Input type="time" aria-label={`${label} time`} value={time} min={min && dateKey === min.slice(0, 10) ? min.slice(11, 16) : undefined}
        onChange={(event) => { if (dateKey && event.target.value) change(`${dateKey}T${event.target.value}`); }} />
    </div>
  );
}