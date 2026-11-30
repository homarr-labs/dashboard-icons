import { searchCatalogResponse } from "@/lib/icons/search-catalog-response"

export function GET(request: Request) {
	return searchCatalogResponse(request, "compact-v1")
}
