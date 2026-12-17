const toListedVersion = (version) => ({
  id: version.id,
  version_number: version.version_number,
  file_name: version.file_name,
  mime_type: version.mime_type,
  file_size: version.file_size,
  uploaded_by: version.uploaded_by,
  created_at: version.created_at,
});

const toListedLink = (link) => ({ entity_type: link.entity_type, entity_id: link.entity_id });

const groupLinksByDocument = (links) => {
  const linksByDocument = new Map();
  for (const link of links) {
    const documentLinks = linksByDocument.get(link.document_id) ?? [];
    documentLinks.push(toListedLink(link));
    linksByDocument.set(link.document_id, documentLinks);
  }
  return linksByDocument;
};

const toListedDocument = (document, versionsById, linksByDocument) => {
  const currentVersion = versionsById.get(document.current_version_id);
  return {
    id: document.id,
    title: document.title,
    description: document.description,
    category: document.category,
    status: document.status,
    visibility: document.visibility,
    review_status: document.review_status,
    issue_date: document.issue_date,
    expiration_date: document.expiration_date,
    created_by: document.created_by,
    created_at: document.created_at,
    updated_at: document.updated_at,
    archived_at: document.archived_at,
    current_version: currentVersion ? toListedVersion(currentVersion) : null,
    links: linksByDocument.get(document.id) ?? [],
  };
};

export const toListedDocuments = ({ documents, versions, links }) => {
  const versionsById = new Map(versions.map((version) => [version.id, version]));
  const linksByDocument = groupLinksByDocument(links);
  return documents.map((document) => toListedDocument(document, versionsById, linksByDocument));
};
