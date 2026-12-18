/**
 * Floor & Dining Table Model (`restaurants/{restaurantId}/res_floors/{floorId}/floor_tables/{tableId}`)
 */
const num = (v) => Number(String(v ?? 0).replace(/[^0-9.\-]/g, "")) || 0;

export class TableModel {
  constructor(data = {}) {
    this.id = String(data.id || "");
    this.cloudPath = String(data.cloudPath || "");
    this.name = String(data.name || this.id);
    this.floor = String(data.floor || "");
    this.floorId = String(data.floorId || "");
    this.seats = num(data.seats || 4);
    this.type = String(data.type || "Regular");
    this.cloudStatus = String(data.cloudStatus || "FREE").toUpperCase();
    this.reservation = data.reservation || null;
  }

  get status() {
    return this.cloudStatus;
  }

  isFree() {
    return this.cloudStatus === "FREE";
  }

  isOccupied() {
    return this.cloudStatus === "OCCUPIED";
  }

  static fromFirestore(docSnap, floorId, floorName) {
    const d = docSnap.data();
    const status = String(d.status || "FREE").toUpperCase();
    return new TableModel({
      id: docSnap.id,
      cloudPath: docSnap.ref.path,
      name: d.tableName || d.name || docSnap.id,
      floor: floorName,
      floorId,
      seats: num(d.capacity),
      type: d.tableType || d.type || "Regular",
      cloudStatus: status,
      reservation:
        status === "RESERVED"
          ? {
              customerName: d.customerName || "",
              phone: d.customerMobile || "",
              guests: d.partySize || d.guests || "",
              time: d.reservationTime || "",
              notes: d.reservationNotes || "",
            }
          : null,
    });
  }

  toFirestorePayload() {
    return {
      tableId: this.id,
      tableName: this.name,
      capacity: this.seats,
      tableType: this.type || "Regular",
      status: this.cloudStatus || "FREE",
    };
  }
}
