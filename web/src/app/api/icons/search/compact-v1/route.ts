import { searchCatalogResponse } from "../response"

export function GET(request: Request) {
	return searchCatalogResponse(request, "compact-v1")
}
