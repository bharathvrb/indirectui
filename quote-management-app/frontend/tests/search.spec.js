describe('Unified quote search workspace', function() {
  'use strict';
  var root, location, timeout, q, controller, componentController, compile, service, view, scope;
  var requests, element, templates = {}, originalConfig;
  var templatePaths = [
    'app/components/shared/quote-table.html',
    'app/components/quote-list/quote-list.html',
    'app/components/support-tickets/support-tickets.html'
  ];

  beforeAll(function(done) {
    var pending = templatePaths.length;
    templatePaths.forEach(function(path) {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', '/base/src/' + path);
      xhr.onload = function() {
        if (xhr.status !== 200) { done.fail('Cannot load test template: ' + path); return; }
        templates[path] = xhr.responseText;
        if (!--pending) done();
      };
      xhr.onerror = function() { done.fail('Cannot load test template: ' + path); };
      xhr.send();
    });
  });

  beforeEach(function() {
    try { localStorage.removeItem('omw-recent-searches'); localStorage.removeItem('omw-filter-values'); localStorage.removeItem('omw-home-size'); } catch (error) { /* storage unavailable */ }
    originalConfig = window.APP_CONFIG;
    window.APP_CONFIG = angular.extend({}, window.APP_CONFIG, { quoteDataLookupOnly: false, defaultCategory: '' });
    requests = [];
    service = {
      getQuotes: jasmine.createSpy('getQuotes').and.callFake(function(params) {
        var deferred = q.defer();
        requests.push({ params: angular.copy(params), deferred: deferred });
        return deferred.promise;
      }),
      getQuote: jasmine.createSpy('getQuote').and.callFake(function(quoteRequestId) {
        var deferred = q.defer();
        requests.push({ params: { quoteRequestId: quoteRequestId }, deferred: deferred });
        return deferred.promise;
      }),
      findQuote: jasmine.createSpy('findQuote').and.callFake(function(criteria) {
        var deferred = q.defer();
        requests.push({ params: angular.copy(criteria), deferred: deferred });
        return deferred.promise;
      })
    };
    angular.mock.module('quoteManagement', function($provide) {
      $provide.value('QuoteService', service);
      $provide.value('AuthService', {
        getUser: function() { return { name: 'Test user' }; },
        isAuthenticated: function() { return true; },
        getReturnUrl: function() { return '/quotes'; }
      });
    });
    angular.mock.inject(function($rootScope, $location, $timeout, $q, $controller, $componentController, $compile, $templateCache, QuoteViewService) {
      root = $rootScope;
      location = $location;
      timeout = $timeout;
      q = $q;
      controller = $controller;
      componentController = $componentController;
      compile = $compile;
      view = QuoteViewService;
      ['login/login', 'quote-list/quote-list', 'quote-detail/quote-detail', 'support-tickets/support-tickets'].forEach(function(path) {
        $templateCache.put('app/components/' + path + '.html', '<div></div>');
      });
      $templateCache.put(templatePaths[0], templates[templatePaths[0]]);
    });
  });

  afterEach(function() {
    window.APP_CONFIG = originalConfig;
    if (scope && !scope.$$destroyed) scope.$destroy();
    if (element) element.remove();
    element = null;
    scope = null;
  });

  // Home (/quotes) shows the default list; the search features live on /search. Specs for lookup-only
  // deployments and for typing in the search box therefore start on /search.
  // route: pass {} to run the controller with no page mode, which shows the search box and the filters together.
  function start(name, url, route) {
    location.url(url || (window.APP_CONFIG.quoteDataLookupOnly ? '/search' : '/quotes'));
    root.$digest();
    scope = root.$new();
    controller(name || 'QuoteListCtrl', route ? { $scope: scope, $route: route } : { $scope: scope });
    root.$digest();
  }

  function resolve(index, rows, extra) {
    var params = requests[index].params;
    requests[index].deferred.resolve({
      data: angular.extend({
        content: rows || [],
        totalElements: rows && rows.length ? params.page * params.size + rows.length : 0,
        totalPages: rows && rows.length ? params.page + 1 : 0,
        page: params.page,
        size: params.size
      }, extra || {})
    });
    root.$digest();
  }

  function renderTable() {
    element = compile('<quote-table rows="quotes" loading="loading" error="error" tracking-id="trackingId" ready="dataReady" ' +
      'current-page="currentPage" total-pages="totalPages" total-elements="totalElements" page-size="pageSize" ' +
      'on-page="goToPage(page)" on-retry="refresh()"></quote-table>')(scope);
    root.$digest();
    return element[0];
  }

  it('uses the confirmed default server page and newest-created ordering once', function() {
    start();
    expect(requests.length).toBe(1);
    expect(requests[0].params).toEqual({ page: 0, size: 25, sort: 'createdAt,desc' });
    expect(scope.loading).toBe(true);
    expect(scope.totalElements).toBeNull();
  });

  it('does not request an unsupported unfiltered list in lookup-only deployments', function() {
    window.APP_CONFIG.quoteDataLookupOnly = true;
    start();
    expect(requests.length).toBe(0);
    expect(scope.lookupOnly).toBe(true);
    expect(scope.loading).toBe(false);
    expect(scope.dataReady).toBe(false);
    expect(scope.searchError).toBeNull();
    element = compile(templates[templatePaths[1]])(scope);
    root.$digest();
    expect(element[0].querySelector('#quote-state')).toBeNull();
    expect(element[0].textContent).toContain('Enter a quote request ID, external ID, or proposal ID');
  });

  it('uses the external ID lookup when that type is chosen in a lookup-only deployment', function() {
    window.APP_CONFIG.quoteDataLookupOnly = true;
    start();
    scope.useSearchType('externalId');
    root.$digest();
    scope.searchTerm = 'PARTNER-EXAMPLE-001';
    scope.onSearchChange();
    timeout.flush(300);
    expect(service.findQuote).toHaveBeenCalledOnceWith({ externalId: 'PARTNER-EXAMPLE-001' });
    expect(service.getQuotes).not.toHaveBeenCalled();
    requests[0].deferred.resolve({ data: { quoteRequestId: 'REQUEST-001', externalId: 'PARTNER-EXAMPLE-001' } });
    root.$digest();
    expect(scope.quotes[0].quoteRequestId).toBe('REQUEST-001');
    expect(scope.totalElements).toBe(1);
  });

  it('supports proposal lookup without sending an invented generic search parameter', function() {
    window.APP_CONFIG.quoteDataLookupOnly = true;
    start('QuoteListCtrl', '/quotes?search=PROPOSAL-001&searchBy=proposalId');
    expect(service.findQuote).toHaveBeenCalledOnceWith({ proposalId: 'PROPOSAL-001' });
    requests[0].deferred.resolve({ data: { quoteRequestId: 'REQUEST-001' } });
    root.$digest();
    expect(scope.totalElements).toBe(1);
    expect(location.search().searchBy).toBe('proposalId');
  });

  it('looks up a quote request ID in lookup-only mode', function() {
    window.APP_CONFIG.quoteDataLookupOnly = true;
    var id = '123456789-11111111-2222-4333-8444-555555555555';
    start('QuoteListCtrl', '/quotes?search=' + id + '&searchBy=quoteRequestId');
    expect(service.getQuote).toHaveBeenCalledOnceWith(id);
    expect(service.findQuote).not.toHaveBeenCalled();
  });

  it('explains unavailable generic text search rather than issuing a rejected request', function() {
    window.APP_CONFIG.quoteDataLookupOnly = true;
    start('QuoteListCtrl', '/quotes?search=Example&searchBy=text');
    expect(requests.length).toBe(0);
    expect(scope.searchError).toContain('requires a quote request ID');
    scope.clearFilters();
    root.$digest();
    expect(scope.searchBy).toBe('text');
    expect(scope.searchError).toBeNull();
    expect(requests.length).toBe(0);
  });

  it('validates external lookup response identity and supports a meaningful 404', function() {
    expect(function() {
      view.readPage({ quoteRequestId: 'Q-1', externalId: 'OTHER' }, { externalId: 'EXPECTED', size: 25 });
    }).toThrow();
    start('QuoteListCtrl', '/quotes?search=EXTERNAL-001&searchBy=externalId');
    requests[0].deferred.reject({ status: 404 });
    root.$digest();
    expect(scope.error).toBe('Quote not found for this identifier.');
  });

  it('uses the documented exact lookup for a complete numeric-prefix quote request ID', function() {
    var id = '123456789-11111111-2222-4333-8444-555555555555';
    start('QuoteListCtrl', '/quotes?search=' + id + '&searchBy=quoteRequestId');
    expect(service.getQuote).toHaveBeenCalledOnceWith(id);
    expect(service.getQuotes).not.toHaveBeenCalled();
    requests[0].deferred.resolve({
      data: { quoteRequestId: id, externalId: 'EXAMPLE-1', customerName: 'Example', state: 'FAILED', sites: [] }
    });
    root.$digest();
    expect(scope.quotes.length).toBe(1);
    expect(scope.quotes[0].quoteRequestId).toBe(id);
    expect(scope.totalElements).toBe(1);
    expect(scope.totalPages).toBe(1);
    expect(scope.currentPage).toBe(0);
    expect(scope.error).toBeNull();
  });

  it('moves focus to the results heading after a page change, then cleans up its timer', function() {
    start('QuoteListCtrl', '/quotes?page=0', {}); // paging is exercised without a page mode: Home itself shows one page only
    resolve(0, [{ quoteRequestId: 'Q-1' }], { totalElements: 60, totalPages: 3 });
    var table = renderTable();
    document.body.appendChild(element[0]);
    angular.element(table.querySelector('button[aria-label="Page 2"]')).triggerHandler('click');
    root.$digest();
    resolve(1, [{ quoteRequestId: 'Q-26' }], { totalElements: 60, totalPages: 3 });
    timeout.flush(0);
    expect(document.activeElement).toBe(table.querySelector('.qm-results-heading'));
  });

  it('counts the loaded quotes in the Support tickets tiles too, with Received and Other, not the server total', function() {
    start('SupportTicketsCtrl', '/support-tickets?ticketNumber=SUP-1');
    requests[0].deferred.resolve({ data: { content: [{ quoteRequestId: 'A', state: 'FAILURE' }, { quoteRequestId: 'B', state: 'RECEIVED' }, { quoteRequestId: 'C', state: 'COMPLETED' }],
      totalElements: 60, totalPages: 20, page: 0, size: 25 } });
    root.$digest();
    element = compile(templates[templatePaths[2]])(scope);
    root.$digest();
    var tiles = Array.prototype.map.call(element[0].querySelectorAll('.qm-kpi-card'), function(tile) {
      return [tile.querySelector('.qm-kpi-label').textContent, tile.querySelector('.qm-kpi-value').textContent];
    });
    expect(tiles).toEqual([['Linked quotes', '3'], ['Received', '1'], ['In progress', '0'], ['Failed', '1'], ['Completed', '1'], ['Other', '0']]);
  });

  it('keeps the ticket URL in sync when the server corrects the page', function() {
    start('SupportTicketsCtrl', '/support-tickets?ticketNumber=SUP-1&page=9');
    requests[0].deferred.resolve({ data: { content: [{ quoteRequestId: 'Q-1' }], totalElements: 1, totalPages: 1, page: 0, size: 25 } });
    root.$digest();
    expect(location.search().page).toBe(0);
  });

  it('labels exact lookups and their filter chips by identifier type', function() {
    start();
    scope.searchBy = 'proposalId'; scope.searchTerm = 'P-1';
    expect(scope.lookupLabel()).toBe('proposal ID');
    expect(scope.activeFilterChips()[0].label).toBe('Proposal ID: P-1');
    scope.searchBy = 'externalId';
    expect(scope.activeFilterChips()[0].label).toBe('External ID: P-1');
    scope.searchBy = 'text';
    expect(scope.lookupLabel()).toBe('');
    expect(scope.activeFilterChips()[0].label).toBe('Search: P-1');
  });

  it('builds an exact lookup only for a chosen identifier type and a non-empty value', function() {
    var id = 'PARTNER-QUOTE-1509260632-df5d85a2-3f08-4876-8848-826f2d3c1551';
    expect(view.lookupCriteria(id, 'quoteRequestId')).toEqual({ quoteRequestId: id });
    expect(view.lookupCriteria(' EXT-1 ', 'externalId')).toEqual({ externalId: 'EXT-1' });
    expect(view.lookupCriteria('P-1', 'proposalId')).toEqual({ proposalId: 'P-1' });
    // No type chosen, the general text search and an empty value never make an exact lookup, whatever the value looks like.
    expect(view.lookupCriteria(id, '')).toBeNull();
    expect(view.lookupCriteria(id, 'text')).toBeNull();
    expect(view.lookupCriteria('   ', 'externalId')).toBeNull();
    expect(view.smart).toBeUndefined();
    expect(view.exactQuoteId).toBeUndefined();
  });

  it('shows server errors as they are and never tries another identifier', function() {
    window.APP_CONFIG.quoteDataLookupOnly = true;
    start('QuoteListCtrl', '/quotes?search=EXT-500&searchBy=externalId');
    requests[0].deferred.reject({ status: 502, data: { code: 'UPSTREAM_FAILED', message: 'QuoteData is unavailable.' } });
    root.$digest();
    expect(service.getQuote).not.toHaveBeenCalled();
    expect(scope.error).toBe('QuoteData is unavailable.');
    scope.$destroy();
    start('QuoteListCtrl', '/quotes?search=EXT-404&searchBy=externalId');
    requests[1].deferred.reject({ status: 404 });
    root.$digest();
    expect(service.getQuote).not.toHaveBeenCalled();
    expect(scope.error).toBe('Quote not found for this identifier.');
  });

  it('supports explicit ID lookup for IDs with other formats and saves the search type', function() {
    start('QuoteListCtrl', '/quotes?search=EXAMPLE-ID&searchBy=quoteRequestId&page=4');
    expect(scope.searchBy).toBe('quoteRequestId');
    expect(service.getQuote).toHaveBeenCalledOnceWith('EXAMPLE-ID');
    expect(location.search().page).toBe(0);
    expect(location.search().searchBy).toBe('quoteRequestId');
  });

  it('allows a UUID-shaped external or opportunity ID to use general search explicitly', function() {
    var id = '11111111-2222-4333-8444-555555555555';
    start('QuoteListCtrl', '/quotes?search=' + id + '&searchBy=text');
    expect(service.getQuote).not.toHaveBeenCalled();
    expect(requests[0].params.search).toBe(id);
    expect(requests[0].params.searchBy).toBeUndefined();
  });

  it('visibly pauses list filters during exact lookup and restores them for general search', function() {
    start('QuoteListCtrl', '/search?search=EXAMPLE-ID&searchBy=quoteRequestId&state=COMPLETED', {});
    element = compile(templates[templatePaths[1]])(scope);
    root.$digest();
    expect(service.getQuote).toHaveBeenCalledOnceWith('EXAMPLE-ID');
    expect(element[0].querySelector('#quote-state').disabled).toBe(true);
    expect(element[0].querySelector('#quote-from').disabled).toBe(true);
    expect(scope.filters.state).toBe('COMPLETED');
    scope.searchBy = 'text';
    scope.applyFilters();
    root.$digest();
    expect(requests[1].params.state).toBe('COMPLETED');
    expect(requests[1].params.search).toBe('EXAMPLE-ID');
    expect(element[0].querySelector('#quote-state').disabled).toBe(false);
  });

  it('does not send an empty explicit quote ID request', function() {
    start('QuoteListCtrl', '/search?searchBy=quoteRequestId');
    expect(requests.length).toBe(0);
    expect(scope.searchError).toBeNull();
    scope.submitSearch();
    expect(requests.length).toBe(0);
    expect(scope.searchError).toBe('Enter a quote request ID.');
    scope.clearFilters();
    root.$digest();
    expect(scope.searchError).toBeNull();
    expect(requests.length).toBe(0);
  });

  it('does not mistake an error envelope or a different quote for a successful ID match', function() {
    var params = { quoteRequestId: 'EXAMPLE-ID', page: 0, size: 25 };
    [{ message: 'Not found' }, { quoteRequestId: 'DIFFERENT-ID' }, { content: [] }, null].forEach(function(response) {
      expect(function() { view.readPage(response, params); }).toThrow();
    });
  });

  it('keeps an exact lookup 404 distinct from successful empty list results', function() {
    start('QuoteListCtrl', '/quotes?search=EXAMPLE-ID&searchBy=quoteRequestId');
    requests[0].deferred.reject({ status: 404 });
    root.$digest();
    expect(scope.error).toBe('Quote not found for this request ID.');
    expect(scope.dataReady).toBe(false);
  });

  it('ignores a stale exact lookup after switching to general search', function() {
    start('QuoteListCtrl', '/quotes?search=EXAMPLE-ID&searchBy=quoteRequestId');
    scope.searchBy = 'text';
    scope.searchTerm = 'Example customer';
    scope.applyFilters();
    resolve(1, [{ quoteRequestId: 'NEW-RESULT' }]);
    requests[0].deferred.resolve({ data: { quoteRequestId: 'EXAMPLE-ID' } });
    root.$digest();
    expect(scope.quotes[0].quoteRequestId).toBe('NEW-RESULT');
    expect(requests.length).toBe(2);
  });

  it('explains network failures and retains the request tracking ID', function() {
    start();
    requests[0].deferred.reject({
      status: 0, headers: function() { return null; }, config: { headers: { trackingId: 'TRACE-CLIENT' } }
    });
    root.$digest();
    expect(scope.error).toContain('Cannot reach the Quote Management server');
    expect(scope.trackingId).toBe('TRACE-CLIENT');
  });

  it('explains unauthorized API responses rather than implying no matching quote', function() {
    start();
    requests[0].deferred.reject({ status: 401 });
    root.$digest();
    expect(scope.error).toContain('Sign in again');
    expect(scope.dataReady).toBe(false);
  });

  it('surfaces proxy service-configuration failures without claiming an empty result', function() {
    start();
    requests[0].deferred.reject({
      status: 503,
      data: { code: 'SERVICE_AUTH_NOT_CONFIGURED', message: 'Configure QuoteData service authentication on the server.', trackingId: 'TRACE-PROXY' }
    });
    root.$digest();
    expect(scope.error).toBe('Configure QuoteData service authentication on the server.');
    expect(scope.trackingId).toBe('TRACE-PROXY');
    expect(scope.dataReady).toBe(false);
  });

  describe('filter boxes', function() {
    function mount() {
      element = compile(templates[templatePaths[1]])(scope);
      root.$digest();
      return element[0];
    }
    function type(id, value) {
      var input = angular.element(element[0].querySelector('#' + id));
      input.val(value).triggerHandler('input');
      input.triggerHandler('change');
      root.$digest();
    }
    beforeEach(function() { try { localStorage.removeItem('omw-filter-values'); } catch (error) { /* storage unavailable */ } });

    it('start minimised behind a Filters button and open to all the fields when it is clicked', function() {
      start('QuoteListCtrl', '/quotes');
      var page = mount();
      var toggle = page.querySelector('#filters-toggle');
      var panel = page.querySelector('#quote-filter-panel');
      expect(toggle.getAttribute('aria-controls')).toBe('quote-filter-panel');
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(toggle.textContent).toContain('Show all filters');
      expect(panel.classList.contains('is-open')).toBe(false);
      angular.element(toggle).triggerHandler('click');
      root.$digest();
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(toggle.textContent).toContain('Hide');
      expect(panel.classList.contains('is-open')).toBe(true);
      ['quote-state', 'quote-category', 'quote-channel', 'quote-from', 'quote-to'].forEach(function(id) {
        expect(panel.querySelector('#' + id)).not.toBeNull();
      });
      angular.element(toggle).triggerHandler('click');
      root.$digest();
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(panel.classList.contains('is-open')).toBe(false);
    });

    it('keep the applied-filter chips visible while minimised, and keep typed values when closed again', function() {
      start('QuoteListCtrl', '/quotes?state=FAILED');
      var page = mount();
      expect(page.querySelector('#quote-filter-panel').classList.contains('is-open')).toBe(false);
      var chips = Array.prototype.map.call(page.querySelectorAll('.qm-chip'), function(chip) { return chip.textContent.replace(/\s+/g, ' ').trim(); });
      expect(chips.join('|')).toContain('State: Failed');
      expect(page.querySelector('.qm-chip-wrap').closest('#quote-filter-panel')).toBeNull();
      expect(page.querySelector('#quote-state').value).toBe('FAILED');
    });

    it('open by themselves while a date error needs fixing, so it is never hidden', function() {
      start('QuoteListCtrl', '/quotes');
      var page = mount();
      scope.validationError = 'Created from must not be after Created to.';
      root.$digest();
      expect(page.querySelector('#quote-filter-panel').classList.contains('is-open')).toBe(true);
      scope.toggleFilters();
      expect(scope.filterPanel.open).toBe(false);
      expect(scope.filtersAreOpen()).toBe(true);
    });

    it('are text boxes with an all-values placeholder and a list of suggestions, not fixed menus', function() {
      start('QuoteListCtrl', '/quotes');
      var page = mount();
      var placeholders = { 'quote-state': 'All states', 'quote-category': 'All categories', 'quote-channel': 'All channels' };
      Object.keys(placeholders).forEach(function(id) {
        var input = page.querySelector('#' + id);
        expect(input.tagName).toBe('INPUT');
        expect(input.getAttribute('placeholder')).toBe(placeholders[id]);
        expect(page.querySelector('datalist#' + id + '-list')).not.toBeNull();
        expect(input.getAttribute('list')).toBe(id + '-list');
      });
      var states = Array.prototype.map.call(page.querySelectorAll('#quote-state-list option'), function(option) { return option.getAttribute('value') + '=' + option.getAttribute('label'); });
      expect(states).toContain('FAILED=Failed');
      expect(states).toContain('FAILURE=Failure');
      scope.filters.state = 'FAILED';
      scope.clearFilters();
      root.$digest();
      expect(page.querySelector('#quote-state').value).toBe('');
    });

    it('send what was typed once it is committed, matched to the spelling QuoteData uses, and drop it when cleared', function() {
      start('QuoteListCtrl', '/quotes', {}); // without a page mode the filters are sent to the backend (Home filters locally)
      resolve(0, [{ quoteRequestId: 'Q-1', category: 'Disconnect', channelType: 'DIRECT', state: 'FAILURE' }]);
      mount();
      type('quote-state', 'failed');
      expect(requests[1].params.state).toBe('FAILED');
      expect(scope.filters.state).toBe('FAILED');
      type('quote-state', 'Failure');
      expect(requests[2].params.state).toBe('FAILURE');
      type('quote-category', '  disconnect ');
      expect(requests[3].params.category).toBe('Disconnect');
      type('quote-channel', 'Wholesale-Partner');
      expect(requests[4].params.channelType).toBe('Wholesale-Partner'); // a value this browser has not seen is still sent
      type('quote-state', '');
      type('quote-category', '');
      expect(requests[requests.length - 1].params.state).toBeUndefined();
      expect(requests[requests.length - 1].params.category).toBeUndefined();
      expect(requests[requests.length - 1].params.channelType).toBe('Wholesale-Partner');
    });

    it('always start from page 0 with 25 rows, whatever filter is committed', function() {
      start('QuoteListCtrl', '/quotes', {});
      resolve(0, [{ quoteRequestId: 'Q-1' }]);
      mount();
      type('quote-state', 'COMPLETED');
      expect(requests[1].params.page).toBe(0);
      expect(requests[1].params.size).toBe(25);
      expect(requests[1].params.sort).toBe('createdAt,desc');
    });

    it('keep suggesting values seen earlier, so a filtered list does not leave a single choice', function() {
      start('QuoteListCtrl', '/quotes');
      resolve(0, [{ quoteRequestId: 'A', category: 'Disconnect' }, { quoteRequestId: 'B', category: 'NEW_QUOTE', channelType: 'DIRECT' }]);
      scope.$destroy();
      requests.length = 0;
      // A later visit loads a list that holds one category only.
      window.APP_CONFIG.defaultCategory = 'Enterprise Multi-Site';
      start('QuoteListCtrl', '/quotes');
      resolve(0, [{ quoteRequestId: 'C', category: 'Enterprise Multi-Site' }]);
      expect(scope.categoryOptions).toEqual(['Disconnect', 'Enterprise Multi-Site', 'NEW_QUOTE']);
      expect(scope.channelTypeOptions).toEqual(['DIRECT']);
      expect(scope.designStatusOptions).toBeUndefined();
    });

    it('cope with unavailable or corrupted stored suggestions', function() {
      localStorage.setItem('omw-filter-values', '{not json');
      start('QuoteListCtrl', '/quotes');
      expect(scope.categoryOptions).toEqual([]);
      localStorage.setItem('omw-filter-values', JSON.stringify({ category: ['Kept', 5, null, '', 'x'.repeat(500)], state: 'oops' }));
      scope.$destroy();
      start('QuoteListCtrl', '/quotes');
      expect(scope.categoryOptions).toEqual(['Kept']);
      spyOn(Storage.prototype, 'setItem').and.throwError('blocked');
      scope.$destroy();
      start('QuoteListCtrl', '/quotes');
      expect(function() { resolve(requests.length - 1, [{ quoteRequestId: 'Z', category: 'Fresh' }]); }).not.toThrow();
      expect(scope.categoryOptions).toContain('Fresh');
    });
  });

  it('maps the QuoteData page field and corrects the URL without another request', function() {
    start('QuoteListCtrl', '/quotes?page=9&state=FAILED', {}); // paging is exercised without a page mode: Home itself shows one page only
    resolve(0, [{ quoteRequestId: 'Q-26', state: 'FAILED' }], { page: 1, totalElements: 51, totalPages: 3 });
    expect(scope.currentPage).toBe(1);
    expect(scope.totalElements).toBe(51);
    expect(scope.totalPages).toBe(3);
    expect(location.search().page).toBe(1);
    expect(location.search().state).toBe('FAILED');
    expect(requests.length).toBe(1);
  });

  it('normalizes optional columns and known response aliases without inventing fields', function() {
    var page = view.readPage({
      quotes: [{ QUOTE_REQUEST_ID: 'Q-1', STATE: 'inProgress', UPDATED_AT: '2026-04-20', skyTicketNumber: 'SKY-1' }],
      totalElements: 1, totalPages: 1, number: 0, size: 25
    }, { page: 0, size: 25 });
    expect(page.items[0].quoteRequestId).toBe('Q-1');
    expect(page.items[0].state).toBe('IN_PROGRESS');
    expect(page.items[0].designStatus).toBeUndefined();
    expect(page.items[0].updatedAt).toBe('2026-04-20');
    expect(page.items[0].customerName).toBeNull();
    expect(page.items[0].supportTicketNumber).toBe('SKY-1');
  });

  it('falls back to SKY tickets when support ticket fields are null, empty, or whitespace', function() {
    var rows = [null, '', '   ', undefined].map(function(value, index) {
      return { quoteRequestId: 'Q-' + index, supportTicketNumber: value, ticketNumber: value, skyTicketNumber: 'SKY-' + index };
    });
    var page = view.readPage(rows, { page: 0, size: 25 });
    page.items.forEach(function(row, index) {
      expect(row.supportTicketNumber).toBe('SKY-' + index);
    });
  });

  it('rejects malformed envelopes and invalid paging metadata', function() {
    [{}, { content: [] }, { content: {}, totalElements: 0 }, { content: [null], totalElements: 1, totalPages: 1, page: 0, size: 25 },
      { content: [], totalElements: 'unknown', totalPages: 0, page: 0, size: 25 },
      { content: [], totalElements: 0, totalPages: 0, page: -1, size: 25 }
    ].forEach(function(data) {
      expect(function() { view.readPage(data, { page: 0, size: 25 }); }).toThrow();
    });
  });

  it('shows malformed API data as an error rather than successful empty results', function() {
    start();
    requests[0].deferred.resolve({ data: { trackingId: 'TRACK-BAD' } });
    root.$digest();
    expect(scope.error).toContain('unrecognized response');
    expect(scope.trackingId).toBe('TRACK-BAD');
    expect(scope.dataReady).toBe(false);
    expect(scope.totalElements).toBeNull();
    expect(scope.loading).toBe(false);
  });

  it('uses latest-request-wins for refresh during an existing request', function() {
    start();
    scope.refresh();
    expect(requests.length).toBe(2);
    resolve(1, [{ quoteRequestId: 'NEW', state: 'COMPLETED' }]);
    resolve(0, [{ quoteRequestId: 'OLD', state: 'FAILED' }]);
    expect(scope.quotes[0].quoteRequestId).toBe('NEW');
    expect(scope.error).toBeNull();
  });

  it('ignores a stale failure and does not finish a newer loading state', function() {
    start('QuoteListCtrl', '/quotes', {});
    scope.filters.state = 'COMPLETED';
    scope.applyFilters();
    requests[0].deferred.reject({ status: 500, data: { trackingId: 'OLD' } });
    root.$digest();
    expect(scope.loading).toBe(true);
    expect(scope.error).toBeNull();
    resolve(1, [{ quoteRequestId: 'NEW' }]);
    expect(scope.quotes[0].quoteRequestId).toBe('NEW');
  });

  it('debounces free text by 300 ms and commits the latest value once', function() {
    start('QuoteListCtrl', '/quotes', {});
    scope.searchTerm = 'first';
    scope.onSearchChange();
    timeout.flush(200);
    scope.searchTerm = '  latest  ';
    scope.onSearchChange();
    timeout.flush(299);
    expect(requests.length).toBe(1);
    timeout.flush(1);
    expect(requests.length).toBe(2);
    expect(requests[1].params.search).toBe('latest');
    root.$digest();
    expect(requests.length).toBe(2);
    expect(location.search().search).toBe('latest');
  });

  it('combines a pending text edit and filter change into one committed request', function() {
    start('QuoteListCtrl', '/quotes', {});
    scope.searchTerm = 'Customer';
    scope.onSearchChange();
    scope.filters.state = 'FAILED';
    scope.applyFilters();
    timeout.flush(300);
    expect(requests.length).toBe(2);
    expect(requests[1].params.search).toBe('Customer');
    expect(requests[1].params.state).toBe('FAILED');
    expect(requests[1].params.page).toBe(0);
  });

  it('flushes a pending search on refresh without sending a second debounced request', function() {
    start('QuoteListCtrl', '/quotes?page=2', {}); // paging is exercised without a page mode: Home itself shows one page only
    scope.searchTerm = 'fresh';
    scope.onSearchChange();
    scope.refresh();
    timeout.flush(300);
    expect(requests.length).toBe(2);
    expect(requests[1].params.page).toBe(0);
    expect(requests[1].params.search).toBe('fresh');
  });

  it('does not commit draft search text when an older page finishes loading', function() {
    start('QuoteListCtrl', '/quotes', {});
    scope.searchTerm = 'draft';
    scope.onSearchChange();
    resolve(0, [{ quoteRequestId: 'Q-1' }]);
    expect(location.search().search).toBeUndefined();
    expect(scope.searchTerm).toBe('draft');
    timeout.flush(300);
    expect(requests.length).toBe(2);
    expect(requests[1].params.search).toBe('draft');
  });

  it('does not erase pending text on a local URL update', function() {
    start('QuoteListCtrl', '/quotes', {});
    scope.filters.state = 'FAILED';
    scope.applyFilters();
    scope.searchTerm = 'typed before digest';
    scope.onSearchChange();
    root.$digest();
    expect(scope.searchTerm).toBe('typed before digest');
    timeout.flush(300);
    expect(requests.length).toBe(3);
    expect(requests[2].params.search).toBe('typed before digest');
  });

  it('cancels the debounce and ignores in-flight results after controller destruction', function() {
    start();
    scope.searchTerm = 'cancelled';
    scope.onSearchChange();
    scope.$destroy();
    timeout.flush(300);
    resolve(0, [{ quoteRequestId: 'LATE' }]);
    expect(requests.length).toBe(1);
    expect(scope.quotes).toEqual([]);
  });

  it('rejects reversed dates without a request or stale results', function() {
    start();
    scope.filters.fromDate = new Date(2026, 4, 12);
    scope.filters.toDate = new Date(2026, 4, 1);
    scope.applyFilters();
    expect(requests.length).toBe(1);
    expect(scope.validationError).toContain('on or before');
    resolve(0, [{ quoteRequestId: 'STALE' }]);
    expect(scope.quotes).toEqual([]);
    expect(scope.totalElements).toBeNull();
    scope.filters.fromDate = null;
    scope.filters.toDate = null;
    scope.applyFilters();
    expect(requests.length).toBe(2);
  });

  it('rejects invalid URL dates and preserves local calendar boundaries for valid dates', function() {
    start('QuoteListCtrl', '/quotes?fromDate=2026-02-31', {});
    expect(requests.length).toBe(0);
    expect(scope.validationError).toContain('valid created dates');
    scope.filters.fromDate = new Date(2026, 4, 1);
    scope.filters.toDate = new Date(2026, 4, 12);
    scope.applyFilters();
    expect(requests.length).toBe(1);
    expect(requests[0].params.createdFrom).toBe('2026-05-01T00:00:00');
    expect(requests[0].params.createdTo).toBe('2026-05-12T23:59:59.999');
    expect(requests[0].params.fromDate).toBeUndefined();
    expect(location.search().fromDate).toBe('2026-05-01');
  });

  it('restores URL date inputs as local Date models without ngModel errors or timezone shifts', function() {
    start('QuoteListCtrl', '/quotes?fromDate=2026-05-01&toDate=2026-05-12', {});
    element = compile(templates[templatePaths[1]])(scope);
    expect(function() { root.$digest(); }).not.toThrow();
    expect(scope.filters.fromDate instanceof Date).toBe(true);
    expect(scope.filters.fromDate.getDate()).toBe(1);
    expect(element[0].querySelector('#quote-from').value).toBe('2026-05-01');
    expect(element[0].querySelector('#quote-to').value).toBe('2026-05-12');
    expect(scope.quoteFilters.fromDate.$valid).toBe(true);
    expect(scope.quoteFilters.toDate.$valid).toBe(true);
    expect(requests[0].params.createdTo).toBe('2026-05-12T23:59:59.999');

    location.url('/quotes?fromDate=2026-05-03&toDate=2026-05-04');
    expect(function() { root.$digest(); }).not.toThrow();
    expect(element[0].querySelector('#quote-from').value).toBe('2026-05-03');
    expect(element[0].querySelector('#quote-to').value).toBe('2026-05-04');
    expect(requests.length).toBe(2);
  });

  it('renders invalid URL dates without an ngModel Date exception and makes no request', function() {
    start('QuoteListCtrl', '/quotes?fromDate=invalid&toDate=2026-02-31');
    element = compile(templates[templatePaths[1]])(scope);
    expect(function() { root.$digest(); }).not.toThrow();
    expect(scope.validationError).toContain('valid created dates');
    expect(requests.length).toBe(0);
    expect(element[0].querySelector('#quote-from').value).toBe('');
    expect(element[0].querySelector('#quote-to').value).toBe('');
  });

  it('invalidates an in-flight failure when URL navigation restores an invalid range', function() {
    start();
    location.url('/quotes?fromDate=2026-05-12&toDate=2026-05-01');
    root.$digest();
    requests[0].deferred.reject({ status: 500, data: { trackingId: 'STALE-FAILURE' } });
    root.$digest();
    expect(requests.length).toBe(1);
    expect(scope.validationError).toContain('on or before');
    expect(scope.loading).toBe(false);
    expect(scope.dataReady).toBe(false);
    expect(scope.error).toBeNull();
    expect(scope.trackingId).toBeNull();
    expect(scope.totalElements).toBeNull();
    expect(scope.quotes).toEqual([]);
  });

  it('clears invalid date input without stale form validity blocking the new request', function() {
    start();
    element = compile(templates[templatePaths[1]])(scope);
    root.$digest();
    scope.quoteFilters.fromDate.$setViewValue('not-a-date');
    root.$digest();
    expect(scope.validationError).toContain('valid created dates');
    expect(requests.length).toBe(1);
    scope.clearFilters();
    root.$digest();
    expect(scope.validationError).toBeNull();
    expect(requests.length).toBe(2);
    expect(requests[1].params.createdFrom).toBeUndefined();
  });

  it('treats a FAILURE state like a failed one: red badge, its own word, and counted as Failed', function() {
    expect(view.stateLabel('FAILURE')).toBe('Failure');
    expect(view.stateLabel('failure')).toBe('Failure');
    expect(view.stateClass('FAILURE')).toBe('bg-danger');
    expect(view.stateClass('FAILED')).toBe('bg-danger');
    start();
    resolve(0, [{ quoteRequestId: 'A', state: 'FAILURE' }, { quoteRequestId: 'B', state: 'FAILED' }, { quoteRequestId: 'C', state: 'COMPLETED' }]);
    expect(scope.kpis).toEqual({ total: 3, received: 0, failed: 2, inProgress: 0, completed: 1, other: 0 });
    var badge = renderTable().querySelector('tbody tr .badge');
    expect(badge.textContent.trim()).toBe('Failure');
    expect(badge.classList.contains('bg-danger')).toBe(true);
  });

  describe('Home shows one page of 25', function() {
    function mount() {
      element = compile(templates[templatePaths[1]])(scope);
      root.$digest();
      return element[0];
    }
    function twentyFive() {
      var rows = [];
      for (var i = 0; i < 25; i++) rows.push({ quoteRequestId: 'Q-' + i, state: i < 4 ? 'FAILED' : 'COMPLETED' });
      return rows;
    }

    it('asks for page 0 with 25 rows once, even when the address asks for another page', function() {
      start('QuoteListCtrl', '/quotes?page=7');
      expect(requests.length).toBe(1);
      expect(requests[0].params.page).toBe(0);
      expect(requests[0].params.size).toBe(25);
      expect(scope.latestOnly).toBe(true);
      expect(scope.currentPage).toBe(0);
      expect(scope.pageSize).toBe(25);
    });

    describe('choosing how many quotes to load', function() {
      function lastRequest() { return requests[requests.length - 1].params; }
      function fiftyRows(n) { var rows = []; for (var i = 0; i < n; i++) rows.push({ quoteRequestId: 'Q-' + i, state: 'COMPLETED' }); return rows; }

      function press(key) {
        var face = document.querySelector('#size-pop .qm-dial-face');
        angular.element(face).triggerHandler({ type: 'keydown', key: key, target: face, preventDefault: function() {} });
        root.$digest();
      }

      it('starts at 25, loads what the dial says and remembers it for the next visit', function() {
        start('QuoteListCtrl', '/quotes');
        expect(lastRequest().size).toBe(25);
        resolve(0, fiftyRows(25), { totalElements: 277, size: 25, totalPages: 12 });
        var page = mount();
        var opener = page.querySelector('#size-open');
        expect(opener.textContent).toContain('Quotes to load');
        expect(opener.querySelector('.qm-size-count').textContent).toBe('25');
        expect(document.querySelector('#size-pop')).toBeNull();
        angular.element(opener).triggerHandler('click'); root.$digest();
        var face = document.querySelector('#size-pop .qm-dial-face');
        expect(face.getAttribute('role')).toBe('slider');
        expect(face.getAttribute('aria-valuenow')).toBe('25');
        expect(document.querySelector('#size-pop .qm-dial-value').textContent).toBe('25');
        // The dial is the only way to choose: no quick sizes and no number box.
        expect(document.querySelector('#size-pop .qm-quick, #size-pop input, #size-pop .qm-pagestack, #size-pop .qm-size-pop-sub')).toBeNull();
        expect(document.querySelector('#size-pop-note')).toBeNull(); // a note appears only to refuse a number
        press('PageUp'); press('PageUp'); press('PageUp'); press('PageUp'); press('PageUp');
        expect(document.querySelector('#size-pop .qm-dial-value').textContent).toBe('75');
        expect(document.querySelector('#size-load').textContent).toContain('Load 75');
        expect(requests.length).toBe(1); // turning the dial asks for nothing
        angular.element(document.querySelector('#size-load')).triggerHandler('click');
        root.$digest(); timeout.flush();
        expect(document.querySelector('#size-pop')).toBeNull();
        expect(page.querySelector('#size-open .qm-size-count').textContent).toBe('75');
        expect(requests.length).toBe(2);
        expect(lastRequest().page).toBe(0);
        expect(lastRequest().size).toBe(75);
        expect(location.search().size).toBe(75);
        expect(localStorage.getItem('omw-home-size')).toBe('75');
        scope.$destroy();
        start('QuoteListCtrl', '/quotes');
        expect(lastRequest().size).toBe(75);
      });

      it('takes the count from the address first, and never more than the maximum', function() {
        start('QuoteListCtrl', '/quotes?size=40');
        expect(lastRequest().size).toBe(40);
        scope.$destroy();
        start('QuoteListCtrl', '/quotes?size=500');
        expect(lastRequest().size).toBe(100);
        scope.$destroy();
        start('QuoteListCtrl', '/quotes?size=abc');
        expect(lastRequest().size).toBe(25);
      });

      it('loads the number on the dial, and refuses anything that is not a whole number from 1 to the maximum', function() {
        start('QuoteListCtrl', '/quotes');
        resolve(0, fiftyRows(25), { totalElements: 277 });
        var before = requests.length;
        [0, 2.5, 101, -3, null, ''].forEach(function(bad) {
          scope.setDraft(bad);
          scope.commitDraft();
          expect(scope.sizeForm.error).toMatch(/whole number from 1 to 100/);
        });
        expect(requests.length).toBe(before);
        scope.setDraft(75);
        scope.commitDraft();
        timeout.flush();
        expect(scope.sizeForm.error).toBe('');
        expect(lastRequest().size).toBe(75);
        expect(scope.pageSize).toBe(75);
        expect(localStorage.getItem('omw-home-size')).toBe('75');
      });

      it('says what Load will ask for, and nothing while the draft is not a usable number', function() {
        start('QuoteListCtrl', '/quotes');
        scope.setDraft(75);
        expect(scope.draftLabel()).toBe('75');
        scope.setDraft(1);
        expect(scope.draftLabel()).toBe('1');
        [500, 0, 2.5, null].forEach(function(bad) { scope.setDraft(bad); expect(scope.draftLabel()).toBe(''); });
      });

      it('keeps the dial inside 1 to the maximum, and Load asks for exactly that', function() {
        start('QuoteListCtrl', '/quotes');
        resolve(0, fiftyRows(25), { totalElements: 277, size: 25, totalPages: 12 });
        var page = mount();
        angular.element(page.querySelector('#size-open')).triggerHandler('click'); root.$digest();
        press('End'); press('ArrowUp');
        expect(document.querySelector('#size-pop .qm-dial-value').textContent).toBe('100');
        press('Home'); press('ArrowDown');
        expect(document.querySelector('#size-pop .qm-dial-value').textContent).toBe('1');
        press('End'); press('PageDown');
        expect(document.querySelector('#size-load').textContent).toContain('Load 90');
        expect(requests.length).toBe(1);
        press('Enter');
        timeout.flush();
        expect(lastRequest().size).toBe(90);
        expect(document.querySelector('#size-pop')).toBeNull();
        expect(page.querySelector('#size-open .qm-size-count').textContent).toBe('90');
      });

      it('closes the pop-up on Escape pressed anywhere, and returns focus to its button', function() {
        start('QuoteListCtrl', '/quotes');
        resolve(0, fiftyRows(25), { totalElements: 277 });
        var page = mount();
        document.body.appendChild(page);
        angular.element(page.querySelector('#size-open')).triggerHandler('click'); root.$digest();
        expect(document.querySelector('#size-pop')).not.toBeNull();
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        root.$digest(); timeout.flush();
        expect(document.querySelector('#size-pop')).toBeNull();
        expect(document.activeElement).toBe(page.querySelector('#size-open'));
        page.remove();
      });

      it('honours APP_CONFIG.homePageSize and homePageSizeMax', function() {
        window.APP_CONFIG = angular.extend({}, window.APP_CONFIG, { homePageSize: 10, homePageSizeMax: 60 });
        start('QuoteListCtrl', '/quotes');
        expect(lastRequest().size).toBe(10);
        expect(scope.sizeChoices).toEqual([10, 25, 50]);
        expect(scope.setPageSize(61)).toBe(false);
        expect(scope.setPageSize(60)).toBe(true);
      });

      it('loads exactly the chosen number once, shows them 25 to a page, and has no Load more', function() {
        start('QuoteListCtrl', '/quotes?size=75');
        expect(lastRequest().size).toBe(75);
        expect(requests.length).toBe(1);
        resolve(0, fiftyRows(75), { totalElements: 277, size: 75, totalPages: 4 });
        expect(scope.totalElements).toBe(75);
        expect(scope.totalPages).toBe(3);
        expect(scope.quotes.length).toBe(25);
        expect(scope.kpis.total).toBe(75);
        var page = mount();
        expect(page.querySelector('#load-more')).toBeNull();
        expect(page.querySelector('quote-table').textContent).toMatch(/1–25 of 75/);
        scope.goToPage(2);
        root.$digest();
        expect(scope.currentPage).toBe(2);
        expect(scope.quotes.map(function(q) { return q.quoteRequestId; })).toEqual(fiftyRows(75).slice(50).map(function(q) { return q.quoteRequestId; }));
        expect(requests.length).toBe(1); // paging is local
        scope.goToPage(3); // past the end: ignored
        expect(scope.currentPage).toBe(2);
      });

      it('filters the loaded quotes without a new request, from page 1, and counts only the matches', function() {
        start('QuoteListCtrl', '/quotes?size=50');
        var rows = fiftyRows(50).map(function(q, i) { q.state = i % 5 === 0 ? 'FAILED' : 'COMPLETED'; q.createdAt = '2026-05-' + (i < 10 ? '0' + i : i % 28 + 1 < 10 ? '0' + (i % 28 + 1) : String(i % 28 + 1)) + 'T10:00:00'; return q; });
        resolve(0, rows, { totalElements: 500, size: 50, totalPages: 10 });
        scope.goToPage(1);
        scope.filters.state = 'failed';
        scope.applyFilters();
        root.$digest();
        expect(requests.length).toBe(1);
        expect(scope.filters.state).toBe('FAILED');
        expect(scope.currentPage).toBe(0);
        expect(scope.totalElements).toBe(10);
        expect(scope.totalPages).toBe(1);
        expect(scope.quotes.length).toBe(10);
        expect(scope.kpis).toEqual({ total: 10, received: 0, failed: 10, inProgress: 0, completed: 0, other: 0 });
        expect(location.search().state).toBe('FAILED');
        scope.clearFilters();
        root.$digest();
        expect(requests.length).toBe(1);
        expect(scope.totalElements).toBe(50);
        expect(scope.quotes.length).toBe(25);
      });

      it('filters by created date on the loaded quotes', function() {
        start('QuoteListCtrl', '/quotes');
        resolve(0, [{ quoteRequestId: 'A', createdAt: '2026-05-01T10:00:00' }, { quoteRequestId: 'B', createdAt: '2026-05-10T23:30:00' }, { quoteRequestId: 'C', createdAt: '2026-05-20T01:00:00' }, { quoteRequestId: 'D', createdAt: null }]);
        scope.filters.fromDate = new Date(2026, 4, 5);
        scope.filters.toDate = new Date(2026, 4, 10);
        scope.applyFilters(); root.$digest();
        expect(requests.length).toBe(1);
        expect(scope.quotes.map(function(q) { return q.quoteRequestId; })).toEqual(['B']);
      });

      it('asks the backend again only for Refresh or a new count, and keeps the filters across both', function() {
        start('QuoteListCtrl', '/quotes');
        resolve(0, [{ quoteRequestId: 'A', state: 'FAILED' }, { quoteRequestId: 'B', state: 'COMPLETED' }]);
        scope.filters.state = 'FAILED'; scope.applyFilters(); root.$digest();
        expect(requests.length).toBe(1);
        scope.refresh(); root.$digest();
        expect(requests.length).toBe(2);
        expect(lastRequest()).toEqual({ page: 0, size: 25, sort: 'createdAt,desc' });
        resolve(1, [{ quoteRequestId: 'A', state: 'FAILED' }, { quoteRequestId: 'B', state: 'COMPLETED' }, { quoteRequestId: 'C', state: 'FAILED' }]);
        expect(scope.quotes.map(function(q) { return q.quoteRequestId; })).toEqual(['A', 'C']);
        scope.setPageSize(50); timeout.flush();
        expect(requests.length).toBe(3);
        expect(lastRequest().size).toBe(50);
        expect(lastRequest().state).toBeUndefined();
      });

      it('leaves the Search page alone: no bar there, and its own size handling', function() {
        start('QuoteListCtrl', '/search?size=40');
        expect(scope.latestOnly).toBe(false);
        expect(scope.setPageSize(50)).toBe(false);
      });
    });

    it('shows no page controls and no "of N" count, though the server holds more quotes', function() {
      start('QuoteListCtrl', '/quotes');
      resolve(0, twentyFive(), { totalElements: 277, size: 25, totalPages: 12 });
      var page = mount();
      expect(page.querySelectorAll('quote-table tbody tr').length).toBe(25);
      expect(page.querySelector('quote-table .pagination')).toBeNull();
      expect(page.querySelector('quote-table .card-footer')).toBeNull();
      expect(page.querySelector('quote-table [role="status"]').textContent).toContain('25 quotes, newest first');
      expect(page.querySelector('quote-table').textContent).not.toMatch(/of 277|Page 1 of/);
      expect(page.querySelector('.qm-sring-total').textContent).toBe('25');
    });

    it('cannot be paged, and makes no further request when asked to', function() {
      start('QuoteListCtrl', '/quotes');
      resolve(0, twentyFive(), { totalElements: 277, size: 25, totalPages: 12 });
      scope.goToPage(1);
      root.$digest();
      expect(requests.length).toBe(1);
      expect(scope.currentPage).toBe(0);
    });

    it('calls the backend again on every Refresh and on a fresh load, never from a stored copy', function() {
      start('QuoteListCtrl', '/quotes');
      resolve(0, twentyFive(), { totalElements: 277, size: 25, totalPages: 12 });
      scope.refresh();
      expect(requests.length).toBe(2);
      expect(requests[1].params).toEqual(requests[0].params);
      resolve(1, twentyFive(), { totalElements: 277, size: 25, totalPages: 12 });
      scope.refresh();
      expect(requests.length).toBe(3);
      scope.$destroy();
      start('QuoteListCtrl', '/quotes');
      expect(requests.length).toBe(4);
    });

    it('still pages the Support tickets list, where several pages of quotes are expected', function() {
      start('SupportTicketsCtrl', '/support-tickets?ticketNumber=SUP-1');
      requests[0].deferred.resolve({ data: { content: [{ quoteRequestId: 'Q-1' }], totalElements: 60, totalPages: 3, page: 0, size: 25 } });
      root.$digest();
      element = compile(templates[templatePaths[2]])(scope);
      root.$digest();
      expect(element[0].querySelector('quote-table .pagination')).not.toBeNull();
    });
  });

  describe('default category', function() {
    var CATEGORY = 'Enterprise Multi-Site';
    beforeEach(function() { window.APP_CONFIG.defaultCategory = CATEGORY; });

    it('sends category on the first load of the default list, as an ordinary Category filter', function() {
      start('QuoteListCtrl', '/quotes');
      expect(requests.length).toBe(1);
      expect(requests[0].params).toEqual({ page: 0, size: 25, sort: 'createdAt,desc', category: CATEGORY });
      expect(scope.filters.category).toBe(CATEGORY);
      expect(scope.categoryOptions).toContain(CATEGORY);
      expect(scope.activeFilterChips().map(function(chip) { return chip.label; })).toEqual(['Category: ' + CATEGORY]);
      expect(location.search().category).toBe(CATEGORY);
    });

    it('is not shown as a chip on the page, while any other filter, or a changed category, still is', function() {
      start('QuoteListCtrl', '/quotes');
      element = compile(templates[templatePaths[1]])(scope);
      root.$digest();
      var page = element[0];
      expect(scope.shownFilterChips()).toEqual([]);
      expect(page.querySelector('.qm-chip-wrap')).toBeNull();
      scope.filters.state = 'FAILED';
      expect(scope.shownFilterChips().map(function(chip) { return chip.label; })).toEqual(['State: Failed']);
      scope.filters.category = 'Disconnect';
      expect(scope.shownFilterChips().map(function(chip) { return chip.label; })).toEqual(['State: Failed', 'Category: Disconnect']);
      scope.filters.category = CATEGORY;
      expect(scope.shownFilterChips().map(function(chip) { return chip.label; })).toEqual(['State: Failed']);
      root.$digest();
      expect(page.querySelectorAll('.qm-chip').length).toBe(1);
      expect(page.querySelector('#quote-category').value).toBe(CATEGORY);
    });

    it('is sent with the one request that loads the quotes; the Category box then filters them here', function() {
      start('QuoteListCtrl', '/quotes');
      expect(requests[0].params).toEqual({ page: 0, size: 25, sort: 'createdAt,desc', category: CATEGORY });
      resolve(0, [{ quoteRequestId: 'A', category: CATEGORY, state: 'FAILED' }, { quoteRequestId: 'B', category: CATEGORY, state: 'COMPLETED' }]);
      scope.filters.state = 'FAILED';
      scope.applyFilters(); root.$digest();
      expect(requests.length).toBe(1); // narrowing the loaded quotes asks the backend for nothing
      expect(scope.quotes.length).toBe(1);
      scope.filters.category = 'Disconnect';
      scope.applyFilters(); root.$digest();
      expect(requests.length).toBe(1);
      expect(scope.quotes.length).toBe(0);
      scope.filters.category = '';
      scope.applyFilters(); root.$digest();
      expect(requests.length).toBe(1);
      expect(scope.quotes.length).toBe(1);
    });

    it('is not applied a second time to the loaded quotes, since the request already asked for it', function() {
      start('QuoteListCtrl', '/quotes');
      resolve(0, [{ quoteRequestId: 'A', category: 'enterprise multi-site ' }, { quoteRequestId: 'B', category: null }]);
      expect(scope.filters.category).toBe(CATEGORY);
      expect(scope.quotes.length).toBe(2);
    });

    it('still scopes the one request when the address holds a filter; that filter is applied to the loaded quotes', function() {
      ['/quotes?state=FAILED', '/quotes?fromDate=2026-01-01', '/quotes?channelType=DIRECT'].forEach(function(url) {
        requests.length = 0;
        start('QuoteListCtrl', url);
        expect(requests.length).toBe(1);
        expect(requests[0].params).toEqual({ page: 0, size: 25, sort: 'createdAt,desc', category: CATEGORY });
        scope.$destroy();
      });
    });

    it('can be cleared or changed without asking the backend, and stays cleared when the address comes back without it', function() {
      start('QuoteListCtrl', '/quotes');
      resolve(0, [{ quoteRequestId: 'A', category: CATEGORY }]);
      scope.clearFilters();
      root.$digest();
      expect(requests.length).toBe(1);
      expect(scope.filters.category).toBe('');
      expect(scope.quotes.length).toBe(1);
      scope.filters.category = 'Disconnect';
      scope.applyFilters();
      root.$digest();
      expect(requests.length).toBe(1);
      expect(scope.quotes.length).toBe(0);
      var withCategory = location.url();
      location.search({ page: 0, size: 25 });
      root.$digest();
      expect(requests.length).toBe(1);
      expect(scope.filters.category).toBe('');
      expect(scope.quotes.length).toBe(1);
      location.url(withCategory);
      root.$digest();
      expect(requests.length).toBe(1);
      expect(scope.filters.category).toBe('Disconnect');
      expect(scope.quotes.length).toBe(0);
    });

    it('is left out when the setting is blank, on Search, and when the default list is off', function() {
      window.APP_CONFIG.defaultCategory = '  ';
      start('QuoteListCtrl', '/quotes');
      expect(requests[0].params.category).toBeUndefined();
      scope.$destroy();
      requests.length = 0;
      window.APP_CONFIG.defaultCategory = CATEGORY;
      start('QuoteListCtrl', '/search');
      expect(requests.length).toBe(0);
      expect(scope.filters.category).toBe('');
      scope.$destroy();
      window.APP_CONFIG.defaultListEnabled = false;
      start('QuoteListCtrl', '/quotes');
      expect(requests.length).toBe(0);
      expect(scope.filters.category).toBe('');
      delete window.APP_CONFIG.defaultListEnabled;
    });

    it('travels as one query value (the space is encoded)', function() {
      var http;
      angular.mock.inject(function($httpParamSerializer) { http = $httpParamSerializer; });
      expect(http({ page: 0, category: CATEGORY })).toBe('category=Enterprise+Multi-Site&page=0');
    });
  });

  describe('refresh only on request', function() {
    it('never reloads by itself, however long the page stays open, and reloads once per Refresh click', function() {
      var interval;
      angular.mock.inject(function($interval) { interval = $interval; });
      start();
      expect(requests.length).toBe(1);
      resolve(0, []);
      interval.flush(10 * 60 * 1000);
      expect(requests.length).toBe(1);
      expect(scope.autoRefresh).toBeUndefined();
      expect(scope.toggleAutoRefresh).toBeUndefined();
      scope.refresh();
      expect(requests.length).toBe(2);
    });

    it('shows the ring and a row per status, all counting the loaded quotes, not the server total', function() {
      start();
      expect(scope.kpis).toBeNull();
      // The server says 277 quotes match; only these 5 are on screen.
      resolve(0, [{ quoteRequestId: 'A', state: 'FAILED' }, { quoteRequestId: 'B', state: 'COMPLETED' }, { quoteRequestId: 'C', state: 'IN_PROGRESS' },
        { quoteRequestId: 'D', state: 'FAILED' }, { quoteRequestId: 'E', state: 'RECEIVED' }], { totalElements: 277, totalPages: 56 });
      expect(scope.totalElements).toBe(5); // Home counts what it loaded, whatever the server says it holds
      expect(scope.kpis).toEqual({ total: 5, received: 1, failed: 2, inProgress: 1, completed: 1, other: 0 });
      element = compile(templates[templatePaths[1]])(scope);
      root.$digest();
      expect(element[0].querySelector('.qm-sring-total').textContent).toBe('5');
      var rows = Array.prototype.map.call(element[0].querySelectorAll('.qm-sring-row'), function(row) {
        return [row.querySelector('.qm-sring-name').textContent, row.querySelector('.qm-sring-count').textContent, row.querySelector('.qm-sring-pct').textContent];
      });
      expect(rows).toEqual([['Received', '1', '20%'], ['In progress', '1', '20%'], ['Failed', '2', '40%'], ['Completed', '1', '20%'], ['Other', '0', '0%']]);
      expect(element[0].querySelector('.qm-kpi-note')).toBeNull();
      expect(element[0].textContent).not.toContain('counts every page');
      expect(element[0].textContent).not.toMatch(/All pages|This page/);
      expect(element[0].querySelector('.qm-quick, .qm-mix, .qm-meta-line, .qm-autorefresh')).toBeNull();
      expect(scope.quickStates).toBeUndefined();
      expect(scope.stateMix).toBeUndefined();
    });

    it('counts any state containing SUCCESS as Completed, in any letter case', function() {
      start();
      var states = ['SUCCESS', 'Success', 'SUCCESSFUL', 'success_with_warnings', 'COMPLETED', 'FAILURE', 'RECEIVED', 'UNSUCCESSFUL_ATTEMPT'];
      resolve(0, states.map(function(state, index) { return { quoteRequestId: 'Q-' + index, state: state }; }));
      // The word has to start a word: UNSUCCESSFUL_ATTEMPT is not a success.
      expect(scope.kpis).toEqual({ total: 8, received: 1, failed: 1, inProgress: 0, completed: 5, other: 1 });
      expect(view.stateClass('UNSUCCESSFUL')).toBe('bg-secondary');
      expect(view.stateClass('PARTIAL_SUCCESS')).toBe('bg-success');
      expect(view.stateClass('SUCCESS')).toBe('bg-success');
      expect(view.stateClass('Successful')).toBe('bg-success');
      expect(view.stateLabel('SUCCESS')).toBe('SUCCESS');
      expect(view.stateClass('RECEIVED')).toBe('bg-primary');
    });

    it('with totalElements 277 and size 25, the ring total shows 25 and the counts come from those 25', function() {
      start();
      var states = ['FAILURE', 'IN_PROGRESS', 'COMPLETED', 'RECEIVED', 'PENDING_APPROVAL'];
      var rows = [];
      for (var i = 0; i < 25; i++) rows.push({ quoteRequestId: 'Q-' + i, state: states[i % 5] });
      resolve(0, rows, { totalElements: 277, size: 25, totalPages: 12 });
      expect(scope.totalElements).toBe(25);
      expect(scope.pageSize).toBe(25);
      expect(scope.kpis).toEqual({ total: 25, received: 5, failed: 5, inProgress: 5, completed: 5, other: 5 });
      element = compile(templates[templatePaths[1]])(scope);
      root.$digest();
      expect(element[0].querySelector('.qm-sring-total').textContent).toBe('25');
      // Home shows the newest 25 only; the server's count is not shown there.
      expect(element[0].textContent).not.toContain('of 277');
    });

    it('puts every state that is not Received, In progress, Failed or Completed under Other, so the five groups add up to the total', function() {
      start();
      var states = ['RECEIVED', 'PENDING_APPROVAL', 'ARCHIVED', null, '', 'IN_PROGRESS', 'COMPLETED', 'FAILED', 'FAILURE'];
      resolve(0, states.map(function(state, index) { return { quoteRequestId: 'Q-' + index, state: state }; }));
      expect(scope.kpis).toEqual({ total: 9, received: 1, failed: 2, inProgress: 1, completed: 1, other: 4 });
      expect(scope.kpis.received + scope.kpis.failed + scope.kpis.inProgress + scope.kpis.completed + scope.kpis.other).toBe(scope.kpis.total);
    });

    it('draws one slice per status that has quotes, and no status stands out, Failed included', function() {
      start();
      resolve(0, [{ quoteRequestId: 'A', state: 'FAILED' }, { quoteRequestId: 'B', state: 'COMPLETED' }, { quoteRequestId: 'C', state: 'RECEIVED' }]);
      element = compile(templates[templatePaths[1]])(scope);
      root.$digest();
      var page = element[0];
      var slices = Array.prototype.map.call(page.querySelectorAll('.qm-sring-seg'), function(node) { return node.getAttribute('class').split(/\s+/).filter(function(name) { return /^qm-sring-(?!seg)/.test(name); })[0]; });
      expect(slices).toEqual(['qm-sring-received', 'qm-sring-failed', 'qm-sring-completed']); // none for the statuses with no quotes
      expect(page.querySelector('.qm-sring').textContent).not.toMatch(/need attention|No failures/);
      expect(page.querySelectorAll('.qm-sring-row.is-active').length).toBe(0);
      expect(page.querySelector('.qm-sring-total').textContent).toBe('3');
      // The same list again is the same object, so a digest settles.
      expect(scope.ringSegments()).toBe(scope.ringSegments());
    });

    describe('the status ring as a filter', function() {
      function load() {
        start('QuoteListCtrl', '/quotes');
        var states = ['FAILED', 'FAILURE', 'COMPLETED', 'SUCCESSFUL', 'RECEIVED', 'IN_PROGRESS', 'ARCHIVED', 'FAILED'];
        resolve(0, states.map(function(state, i) { return { quoteRequestId: 'Q-' + i, state: state }; }));
      }
      function ids() { return scope.quotes.map(function(q) { return q.quoteRequestId; }); }

      it('narrows the loaded quotes to a group without asking the backend, and a second click lifts it', function() {
        load();
        scope.toggleStatus('failed'); root.$digest();
        expect(requests.length).toBe(1);
        expect(ids()).toEqual(['Q-0', 'Q-1', 'Q-7']); // FAILED and FAILURE both count as Failed
        expect(scope.totalElements).toBe(3);
        expect(location.search().status).toBeUndefined(); // a pick is temporary, so it is not kept in the address
        scope.toggleStatus('failed'); root.$digest();
        expect(scope.quotes.length).toBe(8);
        scope.toggleStatus('completed'); root.$digest();
        expect(ids()).toEqual(['Q-2', 'Q-3']);
        scope.toggleStatus('other'); root.$digest();
        expect(ids()).toEqual(['Q-6']);
        expect(requests.length).toBe(1);
      });

      it('keeps showing every group in the ring while one is picked, so another can be chosen', function() {
        load();
        scope.toggleStatus('failed'); root.$digest();
        expect(scope.kpis).toEqual({ total: 8, received: 1, failed: 3, inProgress: 1, completed: 2, other: 1 });
        var page = (element = compile(templates[templatePaths[1]])(scope))[0]; root.$digest();
        expect(page.querySelector('.qm-sring').classList.contains('has-focus')).toBe(true);
        expect(page.querySelector('.qm-sring-row-failed').classList.contains('is-active')).toBe(true);
        expect(page.querySelector('.qm-sring-row-failed').getAttribute('aria-pressed')).toBe('true');
        expect(page.querySelector('.qm-sring-row-other').getAttribute('aria-pressed')).toBe('false');
      });

      it('combines with the other filters, which also change what the ring counts', function() {
        load();
        scope.filters.state = 'FAILED'; scope.applyFilters(); root.$digest();
        expect(scope.kpis.total).toBe(2);
        scope.toggleStatus('failed'); root.$digest();
        expect(ids()).toEqual(['Q-0', 'Q-7']);
        scope.toggleStatus('completed'); root.$digest();
        expect(scope.quotes.length).toBe(0);
      });

      it('shows as a removable chip, and the chip, Clear and the number in the middle all bring every status back', function() {
        load();
        scope.toggleStatus('inProgress'); root.$digest();
        expect(scope.shownFilterChips().map(function(c) { return c.label; })).toContain('Status: In progress');
        scope.removeFilterChip('status'); root.$digest();
        expect(scope.statusFocus).toBe('');
        expect(scope.quotes.length).toBe(8);
        scope.toggleStatus('failed'); scope.clearFilters(); root.$digest();
        expect(scope.statusFocus).toBe('');
        expect(scope.quotes.length).toBe(8);
        var page = (element = compile(templates[templatePaths[1]])(scope))[0]; root.$digest();
        var middle = page.querySelector('.qm-sring-mid');
        expect(middle.disabled).toBe(true); // nothing to lift yet
        expect(middle.textContent).toContain('Quotes');
        scope.toggleStatus('failed'); root.$digest();
        expect(middle.disabled).toBe(false);
        expect(middle.textContent).toContain('Show all');
        angular.element(middle).triggerHandler('click'); root.$digest();
        expect(scope.statusFocus).toBe('');
        expect(scope.quotes.length).toBe(8);
        expect(requests.length).toBe(1);
      });

      it('is lifted by Refresh, which loads everything again, and by any new request', function() {
        load();
        scope.toggleStatus('failed'); root.$digest();
        expect(scope.quotes.length).toBe(3);
        scope.refresh(); root.$digest();
        expect(scope.statusFocus).toBe('');
        expect(requests.length).toBe(2);
        resolve(1, [{ quoteRequestId: 'A', state: 'FAILED' }, { quoteRequestId: 'B', state: 'COMPLETED' }]);
        expect(scope.quotes.length).toBe(2);
        scope.toggleStatus('completed'); root.$digest();
        scope.setPageSize(50); timeout.flush();
        expect(scope.statusFocus).toBe('');
      });

      it('starts with every status after a reload, even if the address says otherwise', function() {
        start('QuoteListCtrl', '/quotes?status=failed');
        expect(scope.statusFocus).toBe('');
        resolve(0, [{ quoteRequestId: 'A', state: 'FAILED' }, { quoteRequestId: 'B', state: 'COMPLETED' }]);
        expect(scope.quotes.length).toBe(2);
        expect(requests.length).toBe(1);
      });

      it('is lifted by a click on empty page space and by Escape, but not by a click on anything that does something', function() {
        load();
        var page = (element = compile(templates[templatePaths[1]])(scope))[0];
        document.body.appendChild(page); root.$digest();
        function click(node) { node.dispatchEvent(new MouseEvent('click', { bubbles: true })); root.$digest(); timeout.verifyNoPendingTasks; }
        scope.toggleStatus('failed'); root.$digest();
        [page.querySelector('.qm-sring-row-completed'), page.querySelector('quote-table'), page.querySelector('#quote-state'), page.querySelector('.qm-sring-chart svg'), page.querySelector('.qm-chip, .qm-sring')].forEach(function(node) {
          if (node) click(node);
        });
        expect(scope.statusFocus).toBe('completed'); // the row click switched it; none of the others lifted it
        click(page.querySelector('#quotes-heading'));
        expect(scope.statusFocus).toBe('');
        scope.toggleStatus('failed'); root.$digest();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); root.$digest();
        expect(scope.statusFocus).toBe('');
        expect(requests.length).toBe(1);
        page.remove();
      });

      it('is Home only: the Search page ignores it', function() {
        start('QuoteListCtrl', '/search?status=failed');
        expect(scope.statusFocus).toBe('');
        scope.toggleStatus('failed');
        expect(scope.statusFocus).toBe('');
      });
    });

    it('shows dashes in the ring while nothing has loaded and after an error, never zeros', function() {
      start();
      element = compile(templates[templatePaths[1]])(scope);
      root.$digest();
      var values = [element[0].querySelector('.qm-sring-total')].concat(Array.prototype.slice.call(element[0].querySelectorAll('.qm-sring-count'))).map(function(node) { return node.textContent; });
      expect(values).toEqual(['—', '—', '—', '—', '—', '—']);
      expect(element[0].querySelectorAll('.qm-sring-seg').length).toBe(0);
      expect(element[0].querySelector('.qm-sring-row').disabled).toBe(true);
      requests[0].deferred.reject({ status: 500, data: { code: 'X', message: 'x' } });
      root.$digest();
      expect(scope.kpis).toBeNull();
    });
  });

  describe('Home and Search are separate pages', function() {
    function mount() {
      element = compile(templates[templatePaths[1]])(scope);
      root.$digest();
      return element[0];
    }
    function hidden(node) { return node.classList.contains('ng-hide'); }
    function tiles(page) { return page.querySelectorAll('.qm-lookup-tile'); }
    function names(page) {
      return Array.prototype.map.call(tiles(page), function(tile) { return tile.querySelector('strong').textContent; });
    }

    it('Home lists the default 25 newest quotes at once and shows the summary tiles, the filters and a link to Search, not the search box', function() {
      window.APP_CONFIG.quoteDataLookupOnly = true; // only limits the Search page
      start('QuoteListCtrl', '/quotes');
      expect(scope.pageMode).toBe('home');
      expect(scope.lookupOnly).toBe(false);
      expect(requests.length).toBe(1);
      expect(requests[0].params).toEqual({ page: 0, size: 25, sort: 'createdAt,desc' });
      var page = mount();
      expect(hidden(page.querySelector('.qm-omnibar-wrap'))).toBe(true);
      expect(tiles(page).length).toBe(0);
      expect(page.querySelector('#quote-state')).not.toBeNull();
      expect(page.querySelectorAll('.qm-sring-row').length).toBe(5);
      expect(page.querySelector('.qm-sring-total')).not.toBeNull();
      expect(page.querySelector('.qm-mix, .qm-quick-pill, #quote-auto-refresh')).toBeNull();
      expect(page.querySelector('.qm-title').textContent).toBe('Quotes');
      expect(page.querySelector('.qm-greeting')).toBeNull();
      expect(page.textContent).not.toMatch(/Good (morning|afternoon|evening)/);
      // Search and the tour are in the left menu, not in the Home banner.
      expect(page.querySelector('a.qm-search-link, #tour-open')).toBeNull();
    });

    it('Home leaves out the External ID column (the shared table keeps it everywhere else)', function() {
      start('QuoteListCtrl', '/quotes');
      resolve(0, [{ quoteRequestId: 'Q-1', externalId: 'EXT-1', state: 'FAILED' }]);
      var home = mount();
      var heads = function(page) { return Array.prototype.map.call(page.querySelectorAll('thead th'), function(n) { return n.textContent.trim(); }); };
      expect(heads(home)).not.toContain('External ID');
      expect(home.querySelectorAll('tbody td').length).toBe(8);
      expect(home.textContent).not.toContain('EXT-1');
    });

    it('counts a Manual complete quote as Completed', function() {
      expect(view.stateLabel('MANUAL_COMPLETE')).toBe('Manual complete');
      expect(view.summary([{ state: 'MANUAL_COMPLETE' }, { state: 'COMPLETED' }, { state: 'FAILED' }]).completed).toBe(2);
    });

    it('Search has no Refresh button and no repeated subtitle, and Clear sits next to Search like on Sales Support Tickets; Home keeps Refresh', function() {
      window.APP_CONFIG.quoteDataLookupOnly = true;
      start('QuoteListCtrl', '/search');
      var page = mount();
      expect(page.querySelector('.qm-head-actions .qm-action-btn')).toBeNull();
      expect(page.querySelector('.qm-subtitle')).toBeNull();
      expect(page.querySelectorAll('.qm-lookup-tile small').length).toBe(1); // only Support ticket explains itself
      var buttons = Array.prototype.map.call(page.querySelectorAll('.qm-omnibar > button'), function(b) { return b.textContent.trim(); });
      expect(buttons).toEqual(['Search', 'Clear']);
      scope.$destroy();
      start('QuoteListCtrl', '/quotes');
      page = mount();
      expect(page.querySelector('.qm-head-actions .qm-action-btn').textContent).toContain('Refresh');
    });

    it('Search starts with Look up by: one tile per lookup type, no value field, no request and no filters', function() {
      window.APP_CONFIG.quoteDataLookupOnly = true;
      start('QuoteListCtrl', '/search');
      expect(scope.pageMode).toBe('search');
      expect(scope.searchBy).toBe('');
      expect(requests.length).toBe(0);
      expect(scope.dataReady).toBe(false);
      var page = mount();
      expect(page.querySelector('#lookup-by-label').textContent).toContain('Look up by');
      expect(names(page)).toEqual(['Quote request ID', 'External ID', 'Proposal ID', 'Support ticket']);
      expect(tiles(page)[3].getAttribute('href')).toBe('#!/support-tickets');
      // Look up by comes before the value field, which stays hidden until a type is chosen; there is no type dropdown.
      expect(hidden(page.querySelector('.qm-omnibar-wrap'))).toBe(true);
      expect(page.querySelector('.qm-lookup').compareDocumentPosition(page.querySelector('.qm-omnibar-wrap')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(page.querySelector('#quote-search-type, .qm-omnibar select')).toBeNull();
      expect(page.querySelector('#quote-state')).toBeNull();
      expect(page.querySelector('.qm-title').textContent).toBe('Search');
      expect(page.textContent).not.toMatch(/Smart search/i);
      expect(page.querySelector('.qm-idle-hidden quote-table')).not.toBeNull();
    });

    it('offers Other fields as a fifth tile only when the backend supports general search', function() {
      start('QuoteListCtrl', '/search');
      expect(scope.lookupOnly).toBe(false);
      expect(names(mount())).toEqual(['Quote request ID', 'External ID', 'Proposal ID', 'Other fields', 'Support ticket']);
    });

    it('choosing a tile shows the value field for that type, selects the tile, focuses the field and clears the old lookup', function() {
      window.APP_CONFIG.quoteDataLookupOnly = true;
      start('QuoteListCtrl', '/search?search=OLD-1&searchBy=quoteRequestId');
      requests[0].deferred.resolve({ data: { quoteRequestId: 'OLD-1' } });
      root.$digest();
      var page = mount();
      document.body.appendChild(page);
      angular.element(tiles(page)[1]).triggerHandler('click');
      timeout.flush();
      expect(scope.searchBy).toBe('externalId');
      expect(scope.searchTerm).toBe('');
      expect(scope.quotes).toEqual([]);
      expect(scope.dataReady).toBe(false);
      expect(requests.length).toBe(1);
      expect(location.search().searchBy).toBe('externalId');
      expect(location.search().search).toBeUndefined();
      expect(hidden(page.querySelector('.qm-omnibar-wrap'))).toBe(false);
      expect(page.querySelector('#lookup-value-label').textContent).toContain('Enter the external ID');
      expect(page.querySelector('#quote-search').getAttribute('placeholder')).toBe('Paste or type the external ID');
      expect(tiles(page)[1].classList.contains('is-selected')).toBe(true);
      expect(tiles(page)[1].getAttribute('aria-pressed')).toBe('true');
      expect(tiles(page)[0].getAttribute('aria-pressed')).toBe('false');
      expect(document.activeElement).toBe(page.querySelector('#quote-search'));
      document.body.removeChild(page);
    });

    it('choosing the type that is already chosen keeps what was typed', function() {
      start('QuoteListCtrl', '/search?search=KEEP-1&searchBy=externalId');
      scope.useSearchType('externalId');
      expect(scope.searchTerm).toBe('KEEP-1');
    });

    it('typing into the value field reaches the controller (the input is not in a child scope) and searches with the chosen type', function() {
      window.APP_CONFIG.quoteDataLookupOnly = true;
      start('QuoteListCtrl', '/search');
      var page = mount();
      angular.element(tiles(page)[1]).triggerHandler('click');
      var input = angular.element(page.querySelector('#quote-search'));
      input.val('hello'); input.triggerHandler('input');
      expect(scope.searchTerm).toBe('hello');
      timeout.flush(300);
      expect(service.findQuote).toHaveBeenCalledOnceWith({ externalId: 'hello' });
    });

    it('asks for a value only after Search is pressed with the value field empty', function() {
      start('QuoteListCtrl', '/search');
      var page = mount();
      angular.element(tiles(page)[0]).triggerHandler('click');
      expect(scope.searchError).toBeNull();
      expect(page.querySelector('.qm-search-error')).toBeNull();
      angular.element(page.querySelector('form')).triggerHandler('submit');
      expect(page.querySelector('.qm-search-error').textContent).toContain('Enter a quote request ID.');
      expect(requests.length).toBe(0);
      scope.useSearchType('externalId');
      root.$digest();
      scope.submitSearch();
      expect(scope.searchError).toBe('Enter an external ID.');
      scope.searchTerm = 'Q-1';
      scope.onSearchChange();
      expect(scope.searchError).toBeNull();
    });

    it('Clear empties the value and the address but keeps the chosen type', function() {
      start('QuoteListCtrl', '/search?search=EXT-1&searchBy=externalId');
      requests[0].deferred.resolve({ data: { quoteRequestId: 'Q-1', externalId: 'EXT-1' } });
      root.$digest();
      scope.clearFilters();
      root.$digest();
      expect(scope.searchBy).toBe('externalId');
      expect(scope.searchTerm).toBe('');
      expect(scope.dataReady).toBe(false);
      expect(location.search().search).toBeUndefined();
      expect(location.search().searchBy).toBe('externalId');
      expect(requests.length).toBe(1);
    });

    it('Search with an ID makes one lookup and hides the idle results once a quote has loaded', function() {
      window.APP_CONFIG.quoteDataLookupOnly = true;
      start('QuoteListCtrl', '/search?search=PARTNER-1&searchBy=externalId');
      expect(service.findQuote).toHaveBeenCalledOnceWith({ externalId: 'PARTNER-1' });
      requests[0].deferred.resolve({ data: { quoteRequestId: 'Q-1', externalId: 'PARTNER-1', state: 'FAILED' } });
      root.$digest();
      var page = mount();
      expect(page.querySelector('.qm-idle-hidden')).toBeNull();
      expect(page.querySelector('#quote-search').value).toBe('PARTNER-1');
    });

    it('does not guess the type of a value: without a chosen type nothing is looked up', function() {
      window.APP_CONFIG.quoteDataLookupOnly = true;
      start('QuoteListCtrl', '/search?search=11111111-2222-4333-8444-555555555555');
      expect(scope.searchBy).toBe('');
      expect(requests.length).toBe(0);
      expect(service.getQuote).not.toHaveBeenCalled();
      expect(service.findQuote).not.toHaveBeenCalled();
    });

    it('moves an old /quotes?search= link to the Search page, keeping the whole query', function() {
      location.url('/quotes?search=OLD-1&searchBy=externalId&state=FAILED');
      root.$digest();
      expect(location.path()).toBe('/search');
      expect(location.search()).toEqual({ search: 'OLD-1', searchBy: 'externalId', state: 'FAILED' });
      location.url('/quotes?state=FAILED');
      root.$digest();
      expect(location.path()).toBe('/quotes');
    });

    it('Home can be switched off with defaultListEnabled: false and then points to Search without any request', function() {
      var original = window.APP_CONFIG.defaultListEnabled;
      window.APP_CONFIG.defaultListEnabled = false;
      start('QuoteListCtrl', '/quotes');
      expect(requests.length).toBe(0);
      expect(scope.listEnabled).toBe(false);
      var page = mount();
      expect(page.textContent).toContain('The default list is turned off');
      expect(page.querySelector('.qm-filter-card')).toBeNull();
      expect(page.querySelector('.qm-action-btn')).toBeNull();
      expect(page.querySelector('.qm-idle-hidden quote-table')).not.toBeNull();
      window.APP_CONFIG.defaultListEnabled = original;
    });
  });

  describe('recent searches', function() {
    function mount() {
      element = compile(templates[templatePaths[1]])(scope);
      root.$digest();
      return element[0];
    }

    // Lookup-only deployments answer with the single matching quote.
    function found(index, term) {
      requests[index].deferred.resolve({ data: { quoteRequestId: term + '-uuid', externalId: term } });
      root.$digest();
    }

    it('remembers only successful exact lookups, newest first, five at most, and replays them with their type', function() {
      window.APP_CONFIG.quoteDataLookupOnly = true;
      start('QuoteListCtrl', '/search');
      scope.useSearchType('externalId');
      root.$digest();
      ['A-1', 'A-2', 'A-3', 'A-4', 'A-5', 'A-6', 'A-2'].forEach(function(term) {
        scope.searchTerm = term;
        scope.applyFilters();
        found(requests.length - 1, term);
      });
      expect(scope.recentSearches.map(function(item) { return item.term; })).toEqual(['A-2', 'A-6', 'A-5', 'A-4', 'A-3']);
      expect(JSON.parse(localStorage.getItem('omw-recent-searches')).length).toBe(5);
      scope.searchTerm = 'NOT-FOUND';
      scope.applyFilters();
      requests[requests.length - 1].deferred.reject({ status: 404, data: { code: 'QUOTE_NOT_FOUND', message: 'Quote not found' } });
      root.$digest();
      expect(scope.recentSearches[0].term).toBe('A-2');
      var host = mount();
      expect(host.querySelectorAll('.qm-recent-chip').length).toBe(5);
      var count = requests.length;
      scope.useSearchType('proposalId');
      root.$digest();
      scope.useRecent({ term: 'A-4', by: 'externalId' });
      expect(scope.searchTerm).toBe('A-4');
      expect(scope.searchBy).toBe('externalId');
      expect(requests.length).toBe(count + 1);
    });

    it('ignores corrupted or unavailable recent-search storage and recent items without a chosen type', function() {
      localStorage.setItem('omw-recent-searches', '{not json');
      start('QuoteListCtrl', '/search');
      expect(scope.recentSearches).toEqual([]);
      localStorage.setItem('omw-recent-searches', JSON.stringify([{ term: 'ok', by: 'externalId' }, { term: 5, by: 'externalId' }, { term: 'bad', by: 'hack' }, { term: 'old', by: 'auto' }, null]));
      scope.$destroy();
      start('QuoteListCtrl', '/search');
      expect(scope.recentSearches).toEqual([{ term: 'ok', by: 'externalId' }]);
      spyOn(Storage.prototype, 'setItem').and.throwError('blocked');
      window.APP_CONFIG.quoteDataLookupOnly = true;
      scope.$destroy();
      start('QuoteListCtrl', '/search');
      scope.useSearchType('externalId');
      root.$digest();
      scope.searchTerm = 'B-1';
      scope.applyFilters();
      expect(function() { found(requests.length - 1, 'B-1'); }).not.toThrow();
      expect(scope.recentSearches[0].term).toBe('B-1');
    });
  });

  it('uses the visible form submit on the Search page to flush the debounce exactly once', function() {
    start('QuoteListCtrl', '/search');
    expect(requests.length).toBe(0);
    element = compile(templates[templatePaths[1]])(scope);
    root.$digest();
    scope.useSearchType('text');
    root.$digest();
    var input = angular.element(element[0].querySelector('#quote-search'));
    input.val('submitted');
    input.triggerHandler('input');
    angular.element(element[0].querySelector('form')).triggerHandler('submit');
    timeout.flush(300);
    expect(requests.length).toBe(1);
    expect(requests[0].params.search).toBe('submitted');
    expect(element[0].querySelector('button[type="submit"]').textContent).toBe('Search');
  });

  it('restores Back/Forward URL filters and pages on Home with exactly one request per navigation', function() {
    start('QuoteListCtrl', '/quotes?state=FAILED&page=2', {}); // paging is exercised without a page mode: Home itself shows one page only
    var firstUrl = location.url();
    scope.filters.state = 'COMPLETED';
    scope.applyFilters();
    root.$digest();
    var secondUrl = location.url();
    expect(requests.length).toBe(2);
    location.url(firstUrl);
    root.$digest();
    expect(requests.length).toBe(3);
    expect(scope.filters.state).toBe('FAILED');
    expect(requests[2].params.page).toBe(2);
    location.url(secondUrl);
    root.$digest();
    expect(requests.length).toBe(4);
    expect(requests[3].params.state).toBe('COMPLETED');
    expect(requests[3].params.page).toBe(0);
  });

  it('restores Back/Forward search terms and pages on the Search page with exactly one request per navigation', function() {
    start('QuoteListCtrl', '/search?search=first&searchBy=text&page=2');
    var firstUrl = location.url();
    scope.searchTerm = 'second';
    scope.applyFilters();
    root.$digest();
    var secondUrl = location.url();
    expect(requests.length).toBe(2);
    location.url(firstUrl);
    root.$digest();
    expect(requests.length).toBe(3);
    expect(scope.searchTerm).toBe('first');
    expect(requests[2].params.page).toBe(2);
    location.url(secondUrl);
    root.$digest();
    expect(requests.length).toBe(4);
    expect(scope.searchTerm).toBe('second');
    expect(requests[3].params.search).toBe('second');
  });

  it('cancels pending search text when navigation restores another URL', function() {
    start('QuoteListCtrl', '/quotes', {});
    scope.searchTerm = 'discarded';
    scope.onSearchChange();
    location.url('/quotes?search=restored&page=3');
    root.$digest();
    timeout.flush(300);
    expect(requests.length).toBe(2);
    expect(scope.searchTerm).toBe('restored');
    expect(requests[1].params.page).toBe(3);
  });

  it('preserves selected and previously observed filter options on empty pages', function() {
    start('QuoteListCtrl', '/quotes?category=Saved&channelType=Partner');
    resolve(0, [{ quoteRequestId: 'Q-1', category: 'Observed', channelType: 'Direct' }]);
    scope.refresh();
    resolve(1, []);
    expect(scope.categoryOptions).toEqual(['Observed', 'Saved']);
    expect(scope.channelTypeOptions).toEqual(['Direct', 'Partner']);
    expect(scope.filters.category).toBe('Saved');
  });

  it('requests a server page without slicing the current rows or duplicating URL requests', function() {
    start('QuoteListCtrl', '/quotes', {}); // paged lists (Home itself shows one page only)
    resolve(0, [{ quoteRequestId: 'Q-1' }], { totalElements: 260, totalPages: 11 });
    scope.goToPage(10);
    root.$digest();
    expect(requests.length).toBe(2);
    expect(requests[1].params.page).toBe(10);
    expect(scope.quotes).toEqual([]);
    resolve(1, [{ quoteRequestId: 'Q-251' }], { totalElements: 260, totalPages: 11 });
    expect(scope.quotes[0].quoteRequestId).toBe('Q-251');
    expect(scope.currentPage).toBe(10);
  });

  it('words access refusals as the epic does, for Home, Search and Sales Support Tickets alike', function() {
    start();
    [
      [403, { code: 'QUOTE_SCOPE_DENIED', trackingId: 'T-1' }, 'You do not have access to this quote. Contact your Sales Support lead if you believe this is an error.'],
      [403, { code: 'ROLE_MISSING', trackingId: 'T-2' }, 'You do not have an OMW role. Request access in myComcastAccess.'],
      [403, { code: 'ACTION_NOT_ALLOWED', trackingId: 'T-3' }, 'You are not allowed to perform this action.'],
      [401, { code: 'GUID_EXPIRED', trackingId: 'T-4' }, 'Session expired. Reopen the case from Dynamics.']
    ].forEach(function(entry, index) {
      scope.refresh();
      requests[requests.length - 1].deferred.reject({ status: entry[0], data: entry[1], headers: function() { return null; } });
      root.$digest();
      expect(scope.error).toBe(entry[2]);
      expect(scope.trackingId).toBe(entry[1].trackingId);
      expect(scope.dataReady).toBe(false);
    });
  });

  it('does not display fake KPI zeros or old rows during an API error', function() {
    start();
    resolve(0, [{ quoteRequestId: 'Q-1', state: 'FAILED' }]);
    scope.refresh();
    expect(scope.totalElements).toBeNull();
    requests[1].deferred.reject({ status: 503, headers: function(name) { return name === 'x-tracking-id' ? 'TRACK-503' : null; } });
    root.$digest();
    expect(scope.error).toBe('The service is temporarily unavailable. Try again shortly.');
    expect(scope.trackingId).toBe('TRACK-503');
    expect(scope.dataReady).toBe(false);
    expect(scope.quotes).toEqual([]);
    expect(scope.totalElements).toBeNull();
  });

  it('renders genuine empty results as success with zero matching quotes', function() {
    start();
    resolve(0, []);
    expect(scope.dataReady).toBe(true);
    expect(scope.totalElements).toBe(0);
    expect(scope.error).toBeNull();
  });

  it('keeps ticket lookup idle until a trimmed nonempty ticket is submitted', function() {
    start('SupportTicketsCtrl', '/support-tickets');
    expect(requests.length).toBe(0);
    scope.ticketNumber = '   ';
    scope.searchByTicket();
    expect(requests.length).toBe(0);
    expect(scope.validationError).toContain('ticket number');
    scope.ticketNumber = '  SKY-123  ';
    scope.searchByTicket();
    root.$digest();
    expect(requests.length).toBe(1);
    expect(requests[0].params).toEqual({ ticketNumber: 'SKY-123', page: 0, size: 25, sort: 'createdAt,desc' });
    expect(scope.ticketNumber).toBe('SKY-123');
    expect(location.search().ticketNumber).toBe('SKY-123');
  });

  it('loads every ticket result page with the committed ticket, not an unsubmitted edit', function() {
    start('SupportTicketsCtrl', '/support-tickets?ticketNumber=SUP-123');
    resolve(0, [{ quoteRequestId: 'Q-1' }], { totalElements: 76, totalPages: 4 });
    scope.ticketNumber = 'unsubmitted';
    scope.goToPage(3);
    root.$digest();
    expect(requests.length).toBe(2);
    expect(requests[1].params.ticketNumber).toBe('SUP-123');
    expect(requests[1].params.page).toBe(3);
    resolve(1, [{ quoteRequestId: 'Q-76' }], { totalElements: 76, totalPages: 4 });
    expect(scope.results[0].quoteRequestId).toBe('Q-76');
    expect(scope.ticketNumber).toBe('unsubmitted');
  });

  it('restores ticket and page from Back/Forward query state once', function() {
    start('SupportTicketsCtrl', '/support-tickets?ticketNumber=FIRST&page=1');
    location.url('/support-tickets?ticketNumber=SECOND&page=2');
    root.$digest();
    expect(requests.length).toBe(2);
    expect(scope.ticketNumber).toBe('SECOND');
    expect(requests[1].params.page).toBe(2);
    location.url('/support-tickets?ticketNumber=FIRST&page=1');
    root.$digest();
    expect(requests.length).toBe(3);
    expect(scope.lastSearchTicket).toBe('FIRST');
    expect(requests[2].params.page).toBe(1);
  });

  it('keeps the most recently searched ticket when responses arrive out of order', function() {
    start('SupportTicketsCtrl', '/support-tickets?ticketNumber=OLD');
    scope.ticketNumber = 'NEW';
    scope.searchByTicket();
    resolve(1, [{ quoteRequestId: 'NEW-QUOTE' }]);
    resolve(0, [{ quoteRequestId: 'OLD-QUOTE' }]);
    expect(scope.results[0].quoteRequestId).toBe('NEW-QUOTE');
    expect(scope.lastSearchTicket).toBe('NEW');
    expect(location.search().ticketNumber).toBe('NEW');
  });

  it('invalidates pending ticket results when cleared or submitted empty', function() {
    start('SupportTicketsCtrl', '/support-tickets?ticketNumber=OLD');
    scope.ticketNumber = '  ';
    scope.searchByTicket();
    resolve(0, [{ quoteRequestId: 'OLD-QUOTE' }]);
    expect(scope.results).toEqual([]);
    expect(scope.dataReady).toBe(false);
    scope.clearSearch();
    root.$digest();
    expect(location.search().ticketNumber).toBeUndefined();
    expect(requests.length).toBe(1);
    expect(scope.validationError).toBeNull();
  });

  it('renders all nine required columns and missing optional values in the shared component', function() {
    start();
    resolve(0, [{ quoteRequestId: 'Q /1', externalId: 'EXT-1', state: null, updatedAt: null }]);
    var table = renderTable();
    var headings = Array.prototype.map.call(table.querySelectorAll('thead th'), function(node) { return node.textContent; });
    expect(headings).toEqual(['Quote Request ID', 'External ID', 'Category', 'State', 'Customer Name',
      'Channel Type', 'Created At', 'Updated At', 'Support Ticket Number']);
    var cells = table.querySelectorAll('tbody td');
    expect(cells.length).toBe(9);
    expect(cells[3].textContent.trim()).toBe('—');
    expect(cells[4].textContent.trim()).toBe('—');
    expect(cells[7].textContent.trim()).toBe('—');
    expect(cells[0].querySelector('a').getAttribute('href')).toBe('#!/quotes/Q%20%2F1');
  });

  it('bounds pagination to seven page numbers with accessible first/last controls', function() {
    start('QuoteListCtrl', '/quotes?page=500', {}); // paging is exercised without a page mode: Home itself shows one page only
    resolve(0, [{ quoteRequestId: 'Q-MIDDLE' }], { totalElements: 25000, totalPages: 1000 });
    var table = renderTable();
    expect(table.querySelectorAll('nav button').length).toBe(11);
    expect(table.querySelector('[aria-current="page"]').textContent).toBe('501');
    expect(table.querySelector('button[aria-label="Last page"]').textContent).toBe('Last');
    var component = componentController('quoteTable', { $element: element }, {
      currentPage: 500, totalPages: 1000, onPage: jasmine.createSpy('onPage')
    });
    expect(component.pages()).toEqual([497, 498, 499, 500, 501, 502, 503]);
    component.goToPage(999);
    expect(component.onPage).toHaveBeenCalledWith({ page: 999 });
    component.goToPage(-1);
    expect(component.onPage.calls.count()).toBe(1);
  });

  it('keeps shared loading, error, and successful-empty states mutually exclusive', function() {
    start();
    var table = renderTable();
    expect(table.querySelectorAll('.qm-skeleton-line').length).toBe(6);
    expect(table.textContent).not.toContain('No records found');
    requests[0].deferred.reject({ status: 403, data: { trackingId: 'DENIED-1' } });
    root.$digest();
    expect(table.querySelector('[role="alert"]').textContent).toContain('Access denied');
    expect(table.textContent).toContain('DENIED-1');
    expect(table.textContent).not.toContain('No records found');
    expect(table.querySelector('table')).toBeNull();
    scope.refresh();
    resolve(1, []);
    expect(table.querySelector('[role="alert"]')).toBeNull();
    expect(table.textContent).toContain('No records found — Quotes');
  });

  it('uses the same results component and labeled controls in both page templates', function() {
    [templates[templatePaths[1]], templates[templatePaths[2]]].forEach(function(template) {
      var host = document.createElement('div');
      host.innerHTML = template;
      expect(host.querySelectorAll('quote-table').length).toBe(1);
      expect(host.querySelectorAll('table').length).toBe(0);
      expect(host.querySelectorAll('.qm-mix, .qm-quick-pill, #quote-auto-refresh').length).toBe(0);
      Array.prototype.forEach.call(host.querySelectorAll('input, select'), function(input) {
        expect(host.querySelector('label[for="' + input.id + '"]')).not.toBeNull();
      });
    });
  });
});
