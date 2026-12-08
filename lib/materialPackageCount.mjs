// Integer arithmetic prevents exact package boundaries rounding up twice.
export function order(values) {
    if (values.length !== 4)
        return null;
    const clean = values.map(v => v.trim().replace(",", "."));
    if (!clean.every(v => /^\d{1,9}(?:\.\d{1,6})?$/.test(v)) || !Number.isInteger(Number(clean[3])))
        return null;
    const scale = BigInt(1000000), one = BigInt(1), zero = BigInt(0);
    const [needed, coverage, waste, stock] = clean.map(v => { const [a, b = ""] = v.split("."); return BigInt(a + b.padEnd(6, "0")); });
    if (coverage === zero)
        return null;
    const base = BigInt(100) * scale;
    const divisor = coverage * base;
    const count = (needed * (base + waste) + divisor - one) / divisor - stock / scale;
    return (count > zero ? count : zero).toString();
}
