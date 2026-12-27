export const pageInfo = (input: { page: number; pageSize: number }, totalItems: number) => ({
  page: input.page,
  pageSize: input.pageSize,
  totalItems,
  totalPages: Math.ceil(totalItems / input.pageSize),
});
export const pageOffset = (input: { page: number; pageSize: number }) =>
  (input.page - 1) * input.pageSize;
