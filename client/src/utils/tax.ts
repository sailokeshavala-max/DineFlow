export function calculateTaxPaise(
  subtotalPaise: number,
  gstBasisPoints: number
): number {
  if (
    !Number.isSafeInteger(subtotalPaise) ||
    subtotalPaise < 0 ||
    !Number.isInteger(gstBasisPoints) ||
    gstBasisPoints < 0 ||
    gstBasisPoints > 10000
  ) {
    throw new Error("Invalid tax calculation inputs.");
  }

  return Number(
    (
      BigInt(subtotalPaise) *
      BigInt(gstBasisPoints) +
      5000n
    ) / 10000n
  );
}