"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface WarehouseChartPoint {
  warehouse: string;
  available: number;
  reserved: number;
  inTransit: number;
  sold: number;
}

export default function StockDistributionChart({
  data,
}: {
  data: WarehouseChartPoint[];
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-zinc-500">
        No warehouse stock data yet.
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
        <XAxis dataKey="warehouse" fontSize={12} />
        <YAxis fontSize={12} />
        <Tooltip />
        <Bar
          dataKey="available"
          name="Available"
          fill="#059669"
          radius={[3, 3, 0, 0]}
        />
        <Bar
          dataKey="reserved"
          name="Reserved"
          fill="#d97706"
          radius={[3, 3, 0, 0]}
        />
        <Bar
          dataKey="inTransit"
          name="Transit"
          fill="#7c3aed"
          radius={[3, 3, 0, 0]}
        />
        <Bar
          dataKey="sold"
          name="Sold"
          fill="#1d4ed8"
          radius={[3, 3, 0, 0]}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
