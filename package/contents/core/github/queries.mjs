const RATE_LIMIT = 'rateLimit { cost remaining resetAt limit }';
const CI_COUNTS = 'checkRunCountsByState { state count } statusContextCountsByState { state count }';

export const VIEWER_QUERY = `query Viewer {
  ${RATE_LIMIT}
  viewer { login }
}`;

export const DISCOVER_QUERY = `query Discover($q: String!, $first: Int!) {
  ${RATE_LIMIT}
  search(query: $q, type: ISSUE_ADVANCED, first: $first) {
    issueCount
    nodes { ... on PullRequest { id updatedAt } }
  }
}`;

export const STATUS_QUERY = `query Status($ids: [ID!]!) {
  ${RATE_LIMIT}
  nodes(ids: $ids) {
    ... on PullRequest {
      id number title url state isDraft createdAt updatedAt mergedAt closedAt
      mergedBy { login }
      author { login }
      repository { nameWithOwner }
      baseRefName headRefName headRefOid
      mergeable reviewDecision
      commits(last: 1) { nodes { commit { oid statusCheckRollup { state contexts { ${CI_COUNTS} } } } } }
      mergeQueueEntry { state position }
    }
  }
}`;

export const detailsAlias = (i) => `p${i}`;

const detailsFields = (idVar) => `... on PullRequest {
      id mergeStateStatus
      labels(first: 20) { nodes { name } }
      reviewRequests(first: 20) {
        nodes { requestedReviewer { ... on User { login } ... on Team { slug organization { login } } } }
      }
      latestOpinionatedReviews(first: 30) {
        nodes { id state submittedAt author { login } }
      }
      reviewThreads(first: 100) {
        totalCount
        nodes {
          id isResolved isOutdated path
          comments(last: 1) { nodes { id createdAt url author { __typename login } } }
        }
      }
      comments(last: 10) { nodes { id createdAt url author { __typename login } } }
      commits(last: 1) { nodes { commit { oid statusCheckRollup { state
        contexts(first: 100) {
          ${CI_COUNTS}
          nodes {
            __typename
            ... on CheckRun { name status conclusion startedAt completedAt detailsUrl isRequired(pullRequestId: $${idVar}) }
            ... on StatusContext { context state targetUrl isRequired(pullRequestId: $${idVar}) }
          }
        }
      } } } }
    }`;

export function detailsQuery(count) {
  const n = Math.max(1, Math.floor(Number(count) || 0));
  const vars = [];
  const parts = [];
  for (let i = 0; i < n; i++) {
    vars.push(`$id${i}: ID!`);
    parts.push(`  ${detailsAlias(i)}: node(id: $id${i}) {
    ${detailsFields(`id${i}`)}
  }`);
  }
  return `query Details(${vars.join(', ')}) {
  ${RATE_LIMIT}
${parts.join('\n')}
}`;
}

export function buildDetailsRequest(ids) {
  const variables = {};
  ids.forEach((id, i) => {
    variables[`id${i}`] = id;
  });
  return { query: detailsQuery(ids.length), variables };
}

export const MERGE_STATE_QUERY = `query MergeState($ids: [ID!]!) {
  ${RATE_LIMIT}
  nodes(ids: $ids) {
    ... on PullRequest { id mergeStateStatus }
  }
}`;

export const requestBody = (query, variables = {}) => JSON.stringify({ query, variables });
