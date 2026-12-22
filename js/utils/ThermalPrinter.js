/**
 * MultiRestro Multi-Transport Thermal Printer Utility
 * Supports:
 * 1. USB / Serial ESC/POS (Web Serial API)
 * 2. Bluetooth BLE ESC/POS (Web Bluetooth API)
 * 3. LAN / Wi-Fi Print Relay (HTTP ESC/POS endpoint)
 * 4. Browser Print / PDF with dynamic @page paper sizing (58mm / 80mm / A4)
 */
import { OrderModel } from "../models/OrderModel.js";

const ESC = 0x1b;
const GS = 0x1d;

const BLE_SERVICE_UUIDS = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
];

let cachedBleChar = null;
let cachedBleDeviceName = "";

function ascii(str = "") {
  return String(str || "")
    .replace(/₹/g, "Rs.")
    .replace(/×/g, "x")
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7E\n]/g, "");
}

function padRow(left, right, width) {
  const l = ascii(left);
  const r = ascii(right);
  const space = Math.max(1, width - l.length - r.length);
  return `${l.slice(0, Math.max(1, width - r.length - 1))}${" ".repeat(space)}${r}`;
}

function dividerChar(style = "Dashed") {
  if (style === "Dotted") return ".";
  if (style === "Solid") return "_";
  if (style === "Double") return "=";
  return "-";
}

function injectDynamicPageStyle(paperSize = "80mm") {
  if (typeof document === "undefined") return;
  let styleEl = document.getElementById("restroone-print-page-style");
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "restroone-print-page-style";
    document.head.appendChild(styleEl);
  }
  const pageRule =
    paperSize === "58mm"
      ? "@page { size: 58mm auto; margin: 2mm 1.5mm; }"
      : paperSize === "A4"
        ? "@page { size: A4 portrait; margin: 12mm; }"
        : "@page { size: 80mm auto; margin: 3mm 2mm; }";
  styleEl.textContent = `@media print { ${pageRule} }`;
}

export class ThermalPrinter {
  static getCapabilities() {
    return {
      serial: typeof navigator !== "undefined" && "serial" in navigator,
      bluetooth: typeof navigator !== "undefined" && "bluetooth" in navigator,
      bleConnected: Boolean(cachedBleChar),
      bleDeviceName: cachedBleDeviceName,
    };
  }

  static buildEscPosReceipt(order, workspace) {
    const s = order?.receiptSettings || workspace?.settings || {};
    const t = OrderModel.calculateTotals(order, workspace?.settings || s);
    const cols = s.paperSize === "58mm" ? 32 : 48;
    const alignCenter = s.billHeaderAlign !== "Left";
    const div = dividerChar(s.billDividerStyle).repeat(cols);
    const doubleDiv = "=".repeat(cols);
    const copies = Math.min(5, Math.max(1, Number(s.billCopies) || 1));

    const enc = new TextEncoder();
    const chunks = [];
    const pushBytes = (...b) => chunks.push(new Uint8Array(b));
    const pushText = (txt) => chunks.push(enc.encode(`${ascii(txt)}\n`));
    const setAlign = (center) => pushBytes(ESC, 0x61, center ? 1 : 0);
    const setBold = (on) => pushBytes(ESC, 0x45, on ? 1 : 0);
    const setSize = (w = 0, h = 0) => pushBytes(GS, 0x21, ((w & 0x07) << 4) | (h & 0x07));

    for (let copy = 0; copy < copies; copy += 1) {
      pushBytes(ESC, 0x40); // Initialize
      setAlign(alignCenter);
      setBold(true);
      setSize(1, 1);
      pushText(s.restaurantName || "MULTIRESTRO");
      setSize(0, 0);
      if (s.billTitle) pushText(String(s.billTitle).toUpperCase());
      setBold(false);
      if (s.receiptHeader) pushText(s.receiptHeader);
      if (s.billSubHeader) pushText(s.billSubHeader);
      if (s.address) pushText(s.address);
      if (s.phone) pushText(`Tel: ${s.phone}`);
      if (s.showGstinOnReceipt !== false && s.gstin) pushText(`GSTIN: ${s.gstin}`);
      if (s.showGstinOnReceipt !== false && s.fssai) pushText(`FSSAI: ${s.fssai}`);

      setAlign(false);
      pushText(div);

      const cleanPrefix = String(s.receiptPrefix || "").replace(/-+$/, "");
      const rawId = String(order.orderNumber || order.id || "").replace(/^#/, "");
      const billNo = cleanPrefix ? `${cleanPrefix}-${rawId}` : `#${rawId}`;
      const tableName =
        workspace?.tables?.find((tb) => tb.id === order.tableId)?.name ||
        order.tableName ||
        order.orderType ||
        "Counter";

      pushText(padRow("Bill No:", billNo, cols));
      pushText(padRow("Table:", tableName, cols));
      pushText(padRow("Type:", order.orderType || "Dine In", cols));
      if (order.waiterName && s.showWaiterName !== false) {
        pushText(padRow("Waiter:", order.waiterName, cols));
      }
      if (s.showCustomer && order.customerName) {
        pushText(padRow("Guest:", order.customerName, cols));
      }

      pushText(div);
      setBold(true);
      pushText(padRow("Item (Qty)", "Amount", cols));
      setBold(false);
      pushText(div);

      for (const item of order.items || []) {
        const lineAmt = OrderModel.calculateRowTotal(item.price, item.quantity).toFixed(2);
        pushText(padRow(`${item.name} x${item.quantity}`, `Rs.${lineAmt}`, cols));
        if (item.variant) pushText(`  [${item.variant}]`);
        if (item.addons?.length) pushText(`  +${item.addons.map((a) => a.name).join(", ")}`);
        if (s.showBillItemNotes && item.notes) pushText(`  Note: ${item.notes}`);
      }

      pushText(div);
      pushText(padRow(t.inclusiveTax ? "Taxable Base" : "Subtotal", `Rs.${t.subtotal.toFixed(2)}`, cols));
      if (t.discount > 0) pushText(padRow("Discount", `-Rs.${t.discount.toFixed(2)}`, cols));
      if (t.serviceCharge > 0) pushText(padRow("Service Charge", `Rs.${t.serviceCharge.toFixed(2)}`, cols));
      if (s.showTaxBreakup !== false) {
        const half = ((Number(t.taxRate) || 0) / 2).toFixed(2).replace(/\.00$/, "");
        pushText(padRow(`CGST (${half}%)`, `Rs.${t.cgst.toFixed(2)}`, cols));
        pushText(padRow(`SGST (${half}%)`, `Rs.${t.sgst.toFixed(2)}`, cols));
      }

      pushText(doubleDiv);
      setBold(true);
      setSize(0, 1);
      pushText(padRow("GRAND TOTAL", `Rs.${t.grandTotal.toFixed(2)}`, cols));
      setSize(0, 0);
      setBold(false);
      pushText(doubleDiv);

      pushText(padRow("Payment:", `${order.paymentMethod || "Cash"} PAID`, cols));
      if ((order.paymentMethod || "Cash") === "Cash" && order.received > 0) {
        pushText(padRow("Received:", `Rs.${Number(order.received).toFixed(2)}`, cols));
        pushText(padRow("Change:", `Rs.${Number(order.change || 0).toFixed(2)}`, cols));
      }

      pushText(div);
      setAlign(true);
      if (s.receiptFooter) pushText(s.receiptFooter);
      if (s.billSocialHandle) pushText(s.billSocialHandle);
      if (s.billTerms) pushText(s.billTerms);
      if (s.showPoweredBy !== false) pushText("Powered by MultiRestro POS");
      pushText("\n\n");

      if (s.autoCutPaper !== false) pushBytes(GS, 0x56, 0x42, 0x00);
      if (s.openCashDrawer && (order.paymentMethod || "Cash") === "Cash") {
        pushBytes(ESC, 0x70, 0x00, 0x19, 0xfa);
      }
    }

    const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
    const out = new Uint8Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }

  static async connectSerial() {
    if (!("serial" in navigator)) {
      throw new Error("USB/Serial printing requires Chrome or Edge on desktop.");
    }
    const port = await navigator.serial.requestPort();
    if (!port.readable && !port.writable) {
      await port.open({ baudRate: 9600 });
      await port.close();
    }
    return "USB / Serial thermal printer paired!";
  }

  static async writeSerial(bytes) {
    if (!("serial" in navigator)) {
      throw new Error("Web Serial is not supported in this browser.");
    }
    const ports = await navigator.serial.getPorts();
    const port = ports[0] || (await navigator.serial.requestPort());
    if (!port.writable) {
      await port.open({ baudRate: 9600 });
    }
    const writer = port.writable.getWriter();
    try {
      await writer.write(bytes);
    } finally {
      writer.releaseLock();
      await port.close().catch(() => {});
    }
  }

  static async connectBluetooth() {
    if (!("bluetooth" in navigator)) {
      throw new Error("Bluetooth printing requires Chrome or Edge with Bluetooth enabled.");
    }
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: BLE_SERVICE_UUIDS,
    });
    const server = await device.gatt.connect();
    let writableChar = null;
    for (const uuid of BLE_SERVICE_UUIDS) {
      try {
        const service = await server.getPrimaryService(uuid);
        const chars = await service.getCharacteristics();
        writableChar = chars.find((c) => c.properties.write || c.properties.writeWithoutResponse);
        if (writableChar) break;
      } catch {
        /* try next common thermal printer service */
      }
    }
    if (!writableChar) {
      throw new Error("Connected device does not expose a writable ESC/POS characteristic.");
    }
    cachedBleChar = writableChar;
    cachedBleDeviceName = device.name || "Bluetooth Printer";
    return `Paired ${cachedBleDeviceName}`;
  }

  static async writeBluetooth(bytes) {
    if (!cachedBleChar || !cachedBleChar.service?.device?.gatt?.connected) {
      await ThermalPrinter.connectBluetooth();
    }
    const chunkSize = 128;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.slice(i, i + chunkSize);
      if (cachedBleChar.properties.writeWithoutResponse) {
        await cachedBleChar.writeValueWithoutResponse(slice);
      } else {
        await cachedBleChar.writeValue(slice);
      }
    }
  }

  static async writeLan(bytes, ip, port = 9100) {
    if (!ip) throw new Error("Set Network Printer IP in Receipt & Thermal Printer settings.");
    const url = /^https?:\/\//i.test(ip) ? ip : `http://${ip}:${port}/print`;
    let binary = "";
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ escposBase64: btoa(binary) }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`LAN printer returned HTTP ${res.status}`);
    } finally {
      clearTimeout(timer);
    }
  }

  static printBrowser(paperSize = "80mm") {
    injectDynamicPageStyle(paperSize);
    window.print();
  }

  /**
   * Dispatches receipt printing to the configured transport (USB/Serial, Bluetooth, LAN, or Browser Print).
   */
  static async printReceipt(order, workspace, { forceBrowser = false } = {}) {
    const s = order?.receiptSettings || workspace?.settings || {};
    const mode = forceBrowser ? "Browser Print" : s.printerConnection || "Browser Print";

    if (mode === "Browser Print") {
      ThermalPrinter.printBrowser(s.paperSize || "80mm");
      return { mode, message: `Opened ${s.paperSize || "80mm"} print layout` };
    }

    const bytes = ThermalPrinter.buildEscPosReceipt(order, workspace);

    if (mode === "USB / Serial") {
      await ThermalPrinter.writeSerial(bytes);
      return { mode, message: "Sent ESC/POS receipt to USB / Serial printer" };
    }
    if (mode === "Bluetooth") {
      await ThermalPrinter.writeBluetooth(bytes);
      return { mode, message: `Sent ESC/POS receipt to ${cachedBleDeviceName || "Bluetooth printer"}` };
    }
    if (mode === "LAN / Wi-Fi") {
      await ThermalPrinter.writeLan(bytes, s.printerIp, s.printerPort || 9100);
      return { mode, message: `Sent ESC/POS receipt to ${s.printerIp}:${s.printerPort || 9100}` };
    }

    ThermalPrinter.printBrowser(s.paperSize || "80mm");
    return { mode: "Browser Print", message: "Opened browser print dialog" };
  }
}
