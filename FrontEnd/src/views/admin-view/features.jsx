'use client';

import { useState, useEffect } from "react";
import axios from "axios";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import {
  Truck,
  Clock,
  Save,
  Loader2,
  CheckCircle2,
  ShieldAlert,
  MapPin,
  Globe2,
  Plus,
  Trash2,
} from "lucide-react";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8050/api";

const NIGERIAN_STATES = [
  "Ondo",
  "Lagos",
  "Abuja (FCT)",
  "Abia",
  "Adamawa",
  "Akwa Ibom",
  "Anambra",
  "Bauchi",
  "Bayelsa",
  "Benue",
  "Borno",
  "Cross River",
  "Delta",
  "Ebonyi",
  "Edo",
  "Ekiti",
  "Enugu",
  "Gombe",
  "Imo",
  "Jigawa",
  "Kaduna",
  "Kano",
  "Katsina",
  "Kebbi",
  "Kogi",
  "Kwara",
  "Nasarawa",
  "Niger",
  "Ogun",
  "Osun",
  "Oyo",
  "Plateau",
  "Rivers",
  "Sokoto",
  "Taraba",
  "Yobe",
  "Zamfara",
];

function AdminFeatures() {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const [deliverySettings, setDeliverySettings] = useState({
    localFee: 3000,
    nationwideFee: 7000,
    freeDeliveryThreshold: 0,
    estimatedDaysLocal: "Same Day Delivery (Akure & Ondo)",
    estimatedDaysNationwide: "1-2 Business Days (Nationwide)",
    stateFees: [],
  });

  // New state override form
  const [newState, setNewState] = useState("Lagos");
  const [newStateFee, setNewStateFee] = useState("");
  const [newStateDays, setNewStateDays] = useState("");

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      setIsLoading(true);
      const response = await axios.get(`${API_BASE_URL}/common/delivery-settings`);
      if (response?.data?.success && response.data.data) {
        const d = response.data.data;
        setDeliverySettings({
          localFee: Number(d.localFee ?? d.lagosFee ?? 3000),
          nationwideFee: Number(d.nationwideFee ?? d.outsideLagosFee ?? 7000),
          freeDeliveryThreshold: Number(d.freeDeliveryThreshold ?? 0),
          estimatedDaysLocal:
            d.estimatedDaysLocal ||
            d.estimatedDaysLagos ||
            "Same Day Delivery (Akure & Ondo)",
          estimatedDaysNationwide:
            d.estimatedDaysNationwide ||
            d.estimatedDaysOutside ||
            "1-2 Business Days (Nationwide)",
          stateFees: Array.isArray(d.stateFees) ? d.stateFees : [],
        });
      }
    } catch (error) {
      console.error("Error fetching delivery settings:", error);
      toast({
        title: "Could not load delivery settings",
        description: "Using current default logistics rates.",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddStateFee = () => {
    if (!newState) return;
    const feeNum = Number(newStateFee);
    if (newStateFee === "" || !Number.isFinite(feeNum) || feeNum < 0) {
      toast({
        title: "Enter a valid fee",
        description: "Please enter a non-negative delivery fee in Naira.",
        variant: "destructive",
      });
      return;
    }

    setDeliverySettings((prev) => {
      const existingIdx = prev.stateFees.findIndex(
        (s) => s.state.toLowerCase() === newState.toLowerCase()
      );
      const entry = {
        state: newState,
        fee: Math.round(feeNum),
        estimatedDays: newStateDays.trim(),
      };
      const updated =
        existingIdx >= 0
          ? prev.stateFees.map((item, idx) => (idx === existingIdx ? entry : item))
          : [...prev.stateFees, entry];
      return { ...prev, stateFees: updated };
    });

    setNewStateFee("");
    setNewStateDays("");
  };

  const handleUpdateStateFeeValue = (idx, field, value) => {
    setDeliverySettings((prev) => ({
      ...prev,
      stateFees: prev.stateFees.map((item, i) =>
        i === idx
          ? {
              ...item,
              [field]: field === "fee" ? Math.max(0, Number(value) || 0) : value,
            }
          : item
      ),
    }));
  };

  const handleRemoveStateFee = (stateName) => {
    setDeliverySettings((prev) => ({
      ...prev,
      stateFees: prev.stateFees.filter(
        (s) => s.state.toLowerCase() !== stateName.toLowerCase()
      ),
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      setIsSaving(true);
      setSavedSuccess(false);

      const payload = {
        localFee: Number(deliverySettings.localFee) || 0,
        nationwideFee: Number(deliverySettings.nationwideFee) || 0,
        lagosFee: Number(deliverySettings.localFee) || 0,
        outsideLagosFee: Number(deliverySettings.nationwideFee) || 0,
        freeDeliveryThreshold: Number(deliverySettings.freeDeliveryThreshold) || 0,
        estimatedDaysLocal: deliverySettings.estimatedDaysLocal,
        estimatedDaysNationwide: deliverySettings.estimatedDaysNationwide,
        localState: "Ondo",
        localCity: "Akure",
        stateFees: deliverySettings.stateFees,
      };

      const response = await axios.put(
        `${API_BASE_URL}/common/delivery-settings`,
        payload
      );

      if (response?.data?.success) {
        if (Array.isArray(response.data.data?.stateFees)) {
          setDeliverySettings((prev) => ({
            ...prev,
            stateFees: response.data.data.stateFees,
          }));
        }
        setSavedSuccess(true);
        toast({
          title: "Delivery rates updated!",
          description:
            "Changes are live across checkout and server-side order verification.",
        });
        setTimeout(() => setSavedSuccess(false), 3000);
      } else {
        toast({
          title: "Failed to update settings",
          description: response?.data?.message || "Please try again.",
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Error updating settings:", error);
      toast({
        title: "Failed to update settings",
        description: error?.response?.data?.message || error.message,
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="font-body min-h-[60vh] flex flex-col items-center justify-center p-6 text-center">
        <Loader2 className="w-8 h-8 animate-spin text-[#111344] mb-3" />
        <p className="text-sm font-semibold text-gray-600">
          Loading logistics & delivery configuration...
        </p>
      </div>
    );
  }

  return (
    <div className="font-body p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="border-b border-gray-200 pb-5">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-[12px] bg-[#111344]/5 text-[#111344] flex items-center justify-center">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-manrope text-xl sm:text-2xl font-black text-[#111344] tracking-tight">
              Logistics & Delivery Pricing
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
              Mobiletrends HQ:{" "}
              <strong className="text-gray-700">Akure, Ondo State</strong>. Set
              default rates and custom per-state delivery fees.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Settings Form (2 cols) */}
        <div className="lg:col-span-2">
          <form
            onSubmit={handleSave}
            className="bg-white border border-[#e5e7eb] rounded-[16px] p-5 sm:p-7 shadow-[0_2px_12px_rgba(0,0,0,0.03)] space-y-6"
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-[#111344]/10 text-[#111344] font-black text-xs flex items-center justify-center">
                  ₦
                </span>
                <h2 className="font-manrope text-base font-bold text-[#0f172a]">
                  Delivery Rates Configuration
                </h2>
              </div>
              <span className="text-[11px] font-semibold bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-full border border-emerald-200/60">
                Live Dynamic Sync
              </span>
            </div>

            {/* Local Pricing Card: Akure & Ondo State */}
            <div className="p-4 rounded-[12px] bg-gray-50/70 border border-gray-200/80 space-y-3">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-emerald-600" />
                <h3 className="font-manrope text-sm font-bold text-gray-900">
                  Local Deliveries (Akure & Ondo State)
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Local Delivery Fee (₦)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-600 font-bold text-sm">
                      ₦
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      value={deliverySettings.localFee}
                      onChange={(e) =>
                        setDeliverySettings({
                          ...deliverySettings,
                          localFee: e.target.value === "" ? "" : Number(e.target.value),
                        })
                      }
                      className="w-full h-11 pl-8 pr-3 rounded-[10px] border border-gray-300 text-sm font-semibold text-gray-900 focus:outline-none focus:border-[#111344] focus:ring-2 focus:ring-[#111344]/10 transition-all bg-white"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Estimated Timeframe
                  </label>
                  <div className="relative">
                    <Clock className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={deliverySettings.estimatedDaysLocal}
                      onChange={(e) =>
                        setDeliverySettings({
                          ...deliverySettings,
                          estimatedDaysLocal: e.target.value,
                        })
                      }
                      placeholder="e.g. Same Day Delivery (Akure & Ondo)"
                      className="w-full h-11 pl-9 pr-3 rounded-[10px] border border-gray-300 text-sm text-gray-900 focus:outline-none focus:border-[#111344] focus:ring-2 focus:ring-[#111344]/10 transition-all bg-white"
                      required
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Nationwide Pricing Card: Default for Other 35 States & FCT */}
            <div className="p-4 rounded-[12px] bg-gray-50/70 border border-gray-200/80 space-y-3">
              <div className="flex items-center gap-2">
                <Globe2 className="w-4 h-4 text-purple-600" />
                <h3 className="font-manrope text-sm font-bold text-gray-900">
                  Default Nationwide Rate (All Other States)
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Nationwide Delivery Fee (₦)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-600 font-bold text-sm">
                      ₦
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      value={deliverySettings.nationwideFee}
                      onChange={(e) =>
                        setDeliverySettings({
                          ...deliverySettings,
                          nationwideFee:
                            e.target.value === "" ? "" : Number(e.target.value),
                        })
                      }
                      className="w-full h-11 pl-8 pr-3 rounded-[10px] border border-gray-300 text-sm font-semibold text-gray-900 focus:outline-none focus:border-[#111344] focus:ring-2 focus:ring-[#111344]/10 transition-all bg-white"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Estimated Timeframe
                  </label>
                  <div className="relative">
                    <Clock className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={deliverySettings.estimatedDaysNationwide}
                      onChange={(e) =>
                        setDeliverySettings({
                          ...deliverySettings,
                          estimatedDaysNationwide: e.target.value,
                        })
                      }
                      placeholder="e.g. 1-2 Business Days (Nationwide)"
                      className="w-full h-11 pl-9 pr-3 rounded-[10px] border border-gray-300 text-sm text-gray-900 focus:outline-none focus:border-[#111344] focus:ring-2 focus:ring-[#111344]/10 transition-all bg-white"
                      required
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Per-State Custom Overrides */}
            <div className="p-4 rounded-[12px] bg-gray-50/70 border border-gray-200/80 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#111344]" />
                  <h3 className="font-manrope text-sm font-bold text-gray-900">
                    Custom State Rates ({deliverySettings.stateFees.length})
                  </h3>
                </div>
                <span className="text-[11px] text-gray-500">
                  Overrides default fee for specific states
                </span>
              </div>

              {/* Add State Row */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                    State
                  </label>
                  <select
                    value={newState}
                    onChange={(e) => setNewState(e.target.value)}
                    className="w-full h-10 px-3 rounded-[10px] border border-gray-300 text-xs sm:text-sm font-medium text-gray-900 bg-white focus:outline-none focus:border-[#111344]"
                  >
                    {NIGERIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                    Fee (₦)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    placeholder="e.g. 5000"
                    value={newStateFee}
                    onChange={(e) => setNewStateFee(e.target.value)}
                    className="w-full h-10 px-3 rounded-[10px] border border-gray-300 text-xs sm:text-sm font-semibold text-gray-900 bg-white focus:outline-none focus:border-[#111344]"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                    Timeframe (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Next Day"
                    value={newStateDays}
                    onChange={(e) => setNewStateDays(e.target.value)}
                    className="w-full h-10 px-3 rounded-[10px] border border-gray-300 text-xs sm:text-sm text-gray-900 bg-white focus:outline-none focus:border-[#111344]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <Button
                    type="button"
                    onClick={handleAddStateFee}
                    className="w-full h-10 rounded-[10px] bg-[#111344] hover:bg-[#0C1172] text-white text-xs font-semibold flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </Button>
                </div>
              </div>

              {/* Existing Custom State Overrides List */}
              {deliverySettings.stateFees.length > 0 && (
                <div className="space-y-2 pt-1">
                  {deliverySettings.stateFees.map((entry, idx) => (
                    <div
                      key={entry.state}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white border border-gray-200/80 rounded-[10px] p-2.5"
                    >
                      <div className="sm:col-span-4 font-semibold text-xs sm:text-sm text-gray-900 px-1">
                        {entry.state}
                      </div>
                      <div className="sm:col-span-3">
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500 text-xs font-bold">
                            ₦
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="100"
                            value={entry.fee}
                            onChange={(e) =>
                              handleUpdateStateFeeValue(idx, "fee", e.target.value)
                            }
                            className="w-full h-9 pl-6 pr-2 rounded-[8px] border border-gray-200 text-xs font-semibold text-gray-900 focus:outline-none focus:border-[#111344]"
                          />
                        </div>
                      </div>
                      <div className="sm:col-span-4">
                        <input
                          type="text"
                          value={entry.estimatedDays || ""}
                          placeholder="Uses default timeframe"
                          onChange={(e) =>
                            handleUpdateStateFeeValue(
                              idx,
                              "estimatedDays",
                              e.target.value
                            )
                          }
                          className="w-full h-9 px-2.5 rounded-[8px] border border-gray-200 text-xs text-gray-700 focus:outline-none focus:border-[#111344]"
                        />
                      </div>
                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleRemoveStateFee(entry.state)}
                          className="p-2 rounded-[8px] text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title={`Remove ${entry.state} override`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Free Delivery Threshold */}
            <div className="p-4 rounded-[12px] bg-gray-50/70 border border-gray-200/80 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-gray-700">
                  Free Delivery Threshold (Optional)
                </label>
                <span className="text-[11px] text-gray-400">
                  Set to 0 to disable
                </span>
              </div>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-600 font-bold text-sm">
                  ₦
                </span>
                <input
                  type="number"
                  min="0"
                  step="5000"
                  value={deliverySettings.freeDeliveryThreshold}
                  onChange={(e) =>
                    setDeliverySettings({
                      ...deliverySettings,
                      freeDeliveryThreshold:
                        e.target.value === "" ? "" : Number(e.target.value),
                    })
                  }
                  placeholder="0 (disabled)"
                  className="w-full h-11 pl-8 pr-3 rounded-[10px] border border-gray-300 text-sm font-semibold text-gray-900 focus:outline-none focus:border-[#111344] focus:ring-2 focus:ring-[#111344]/10 transition-all bg-white"
                />
              </div>
              <p className="text-[11px] text-gray-500">
                If order subtotal meets or exceeds this amount, delivery becomes
                free automatically.
              </p>
            </div>

            {/* Submit CTA */}
            <div className="pt-2 flex items-center justify-end gap-3">
              <Button
                type="submit"
                disabled={isSaving}
                className="bg-[#111344] hover:bg-[#0C1172] text-white rounded-[8px] px-6 h-11 font-semibold text-sm transition-all shadow-sm flex items-center gap-2"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving Rates...</span>
                  </>
                ) : savedSuccess ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                    <span>Saved Successfully</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>Save Delivery Settings</span>
                  </>
                )}
              </Button>
            </div>
          </form>
        </div>

        {/* Live Customer Preview (1 col) */}
        <div className="space-y-4">
          <div className="bg-white border border-[#e5e7eb] rounded-[16px] p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)] space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-600">
              <Truck className="w-4 h-4 text-[#111344]" />
              Live Checkout Preview
            </div>

            <p className="text-xs text-gray-600">
              Live customer rates based on delivery destination:
            </p>

            <div className="space-y-2.5">
              <div className="p-3 rounded-[10px] border border-emerald-200/80 bg-emerald-50/50 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-emerald-950">
                    Akure & Ondo State
                  </p>
                  <p className="text-[11px] text-emerald-700">
                    {deliverySettings.estimatedDaysLocal ||
                      "Same Day Delivery (Akure & Ondo)"}
                  </p>
                </div>
                <span className="text-sm font-black text-emerald-950 shrink-0">
                  ₦{Number(deliverySettings.localFee || 0).toLocaleString("en-NG")}
                </span>
              </div>

              <div className="p-3 rounded-[10px] border border-purple-200/80 bg-purple-50/50 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-purple-950">
                    Default Nationwide
                  </p>
                  <p className="text-[11px] text-purple-700">
                    {deliverySettings.estimatedDaysNationwide ||
                      "1-2 Business Days (Nationwide)"}
                  </p>
                </div>
                <span className="text-sm font-black text-purple-950 shrink-0">
                  ₦
                  {Number(deliverySettings.nationwideFee || 0).toLocaleString(
                    "en-NG"
                  )}
                </span>
              </div>

              {deliverySettings.stateFees.length > 0 && (
                <div className="pt-2 border-t border-gray-100 space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    Custom State Rates
                  </p>
                  {deliverySettings.stateFees.map((st) => (
                    <div
                      key={st.state}
                      className="p-2.5 rounded-[10px] border border-gray-200/80 bg-gray-50/60 flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="text-xs font-bold text-gray-900">
                          {st.state}
                        </p>
                        {st.estimatedDays && (
                          <p className="text-[11px] text-gray-500">
                            {st.estimatedDays}
                          </p>
                        )}
                      </div>
                      <span className="text-xs font-extrabold text-[#111344] shrink-0">
                        ₦{Number(st.fee || 0).toLocaleString("en-NG")}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {deliverySettings.freeDeliveryThreshold > 0 && (
                <div className="p-2.5 rounded-[10px] border border-emerald-200 bg-emerald-50 text-[11px] text-emerald-800 font-medium">
                  Free delivery applies on orders above ₦
                  {Number(deliverySettings.freeDeliveryThreshold).toLocaleString(
                    "en-NG"
                  )}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-gray-100 flex items-center gap-2 text-[11px] text-gray-400">
              <ShieldAlert className="w-3.5 h-3.5 text-gray-500 shrink-0" />
              <span>
                All order totals are verified server-side with these dynamic
                rates.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminFeatures;
