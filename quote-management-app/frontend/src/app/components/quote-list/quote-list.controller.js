'use strict';

angular.module('quoteManagement')
  .controller('QuoteListCtrl', ['$scope', '$location', '$timeout', '$route', 'QuoteViewService',
    function($scope, $location, $timeout, $route, QuoteViewService) {
      var view = QuoteViewService;
      var searchTimer;
      var lastQuery;
      var filterChips = [];
      var filterKeys = ['state', 'designStatus', 'category', 'channelType'];
      var searchTypes = ['quoteRequestId', 'externalId', 'proposalId', 'text'];
      $scope.categoryOptions = [];
      $scope.channelTypeOptions = [];
      $scope.designStatusOptions = [];
      $scope.stateOptions = ['RECEIVED', 'IN_PROGRESS', 'PENDING_APPROVAL', 'COMPLETED', 'FAILED', 'FAILURE'];
      $scope.displayValue = view.displayValue;
      // The filter fields start hidden; a date error opens them so it is never missed.
      $scope.filterPanel = { open: false };
      $scope.filtersAreOpen = function() { return $scope.filterPanel.open || !!$scope.validationError; };
      $scope.toggleFilters = function() {
        if ($scope.validationError) return;
        $scope.filterPanel.open = !$scope.filterPanel.open;
      };
      // The five status cards of the overview, in the order they are read: Received to Other adds up to the total.
      $scope.kpiTiles = [
        { key: 'received', label: 'Received', icon: 'bi-inbox' },
        { key: 'inProgress', label: 'In progress', icon: 'bi-hourglass-split' },
        { key: 'failed', label: 'Failed', icon: 'bi-exclamation-octagon' },
        { key: 'completed', label: 'Completed', icon: 'bi-check2-circle' },
        { key: 'other', label: 'Other', icon: 'bi-three-dots' }
      ];
      $scope.getStateLabel = view.stateLabel;
      // The status ring: clicking a slice or its row narrows the loaded quotes to that group (a second click lifts it).
      // It is a group, not the State filter: Failed also covers FAILURE, Completed any state containing SUCCESS.
      $scope.statusFocus = '';
      var STATUS_KEYS = ['received', 'inProgress', 'failed', 'completed', 'other'];
      var RING_R = 54, RING_C = 2 * Math.PI * 54, RING_GAP = 3.2;
      var ringCache = { sig: null, segments: [] };
      // The slices of the ring, worked out only when the counts change (a new list every digest would never settle).
      $scope.ringSegments = function() {
        var k = $scope.kpis;
        var sig = k ? [k.total].concat(STATUS_KEYS.map(function(key) { return k[key]; })).join(',') : '';
        if (sig === ringCache.sig) return ringCache.segments;
        var offset = 0;
        ringCache = { sig: sig, segments: !k || !k.total ? [] : STATUS_KEYS.filter(function(key) { return k[key] > 0; }).map(function(key) {
          var length = RING_C * k[key] / k.total;
          var drawn = Math.max(length - (k.total === k[key] ? 0 : RING_GAP), 0.1);
          var segment = { key: key, dash: drawn.toFixed(2) + ' ' + (RING_C - drawn).toFixed(2), offset: (-offset).toFixed(2) };
          offset += length;
          return segment;
        }) };
        return ringCache.segments;
      };
      $scope.statusShare = function(key) { return $scope.kpis && $scope.kpis.total ? Math.round(100 * $scope.kpis[key] / $scope.kpis.total) : 0; };
      $scope.toggleStatus = function(key) {
        if (!$scope.latestOnly || STATUS_KEYS.indexOf(key) === -1) return;
        $scope.statusFocus = $scope.statusFocus === key ? '' : key;
        $scope.currentPage = 0;
        refilterHome();
      };
      // Back to every status: the number in the middle, empty page space, Escape, Refresh and any reload all do this. The pick is
      // temporary on purpose, so it is not kept in the address.
      $scope.showAllStatuses = function() {
        if (!$scope.latestOnly || !$scope.statusFocus) return;
        $scope.statusFocus = '';
        $scope.currentPage = 0;
        refilterHome();
      };
      // A click on empty page space lifts the pick; a click on anything that does something (the ring, the table, the filters, a
      // button, a link, a box, a pop-up) does not.
      var KEEPS_PICK = '.qm-sring, quote-table, .qm-filter-card, a, button, input, select, textarea, label, [role="dialog"], .qm-chip, .qm-size-pop';
      function onDocumentClick(event) {
        var target = event.target;
        if (!$scope.statusFocus || !target || !target.closest || target.closest(KEEPS_PICK)) return;
        $scope.$evalAsync($scope.showAllStatuses);
      }
      function onDocumentKey(event) {
        if (event.key === 'Escape' && $scope.statusFocus && !$scope.sizeForm.open && !document.querySelector('[role="dialog"]')) $scope.$evalAsync($scope.showAllStatuses);
      }
      // Registered at the end of the controller, once it is known whether this is Home.
      function listenForStatusLift() {
        if (!$scope.latestOnly) return;
        document.addEventListener('click', onDocumentClick);
        document.addEventListener('keydown', onDocumentKey);
        $scope.$on('$destroy', function() {
          document.removeEventListener('click', onDocumentClick);
          document.removeEventListener('keydown', onDocumentKey);
        });
      }
      $scope.statusLabel = function(key) {
        return $scope.kpiTiles.filter(function(tile) { return tile.key === key; }).map(function(tile) { return tile.label; })[0] || '';
      };
      $scope.validationError = null;
      $scope.searchError = null;
      // Which kind of ID the Search page looks up; empty until the person chooses one.
      $scope.searchBy = '';
      $scope.submitted = false;
      $scope.lookupOnly = !!(window.APP_CONFIG && window.APP_CONFIG.quoteDataLookupOnly);
      // The route says which page this is: 'home' (default list and filters), 'search' (the search features),
      // or nothing, which shows both together.
      var route = $route.current && $route.current.$$route;
      $scope.pageMode = route && route.mode || null;
      // Home always lists; quoteDataLookupOnly only limits what the Search page offers.
      if ($scope.pageMode === 'home') $scope.lookupOnly = false;
      // Search never lists without something to look for. Home can be switched off with defaultListEnabled: false.
      $scope.requireTerm = $scope.pageMode === 'search';
      // Home shows only the newest quotes: one request, no further pages. Reloading or pressing Refresh asks the backend again.
      // How many is the person's choice: 25 to start with (APP_CONFIG.homePageSize), any whole number up to
      // APP_CONFIG.homePageSizeMax, remembered in this browser. ?size= in the address wins, so a link keeps its count.
      $scope.latestOnly = $scope.pageMode === 'home';
      var appConfig = window.APP_CONFIG || {};
      var HOME_SIZE_MAX = view.integer(appConfig.homePageSizeMax, 100, 1);
      var HOME_PAGE_SIZE = Math.min(HOME_SIZE_MAX, view.integer(appConfig.homePageSize, 25, 1));
      var HOME_SIZE_KEY = 'omw-home-size';
      // Home asks the backend once for the chosen number of quotes and then works on those: the filters narrow them in the
      // browser and the table shows them HOME_VIEW_SIZE at a time. Only Refresh, or a new count, asks the backend again.
      var HOME_VIEW_SIZE = 25;
      var homeRows = null;   // everything the last request returned
      var homeKey = null;    // how many that request asked for
      $scope.tablePageSize = $scope.latestOnly ? HOME_VIEW_SIZE : null;
      $scope.sizeMax = HOME_SIZE_MAX;
      $scope.sizeChoices = [10, 25, 50, 75, 100].filter(function(n) { return n <= HOME_SIZE_MAX; });
      // One object, so the bar (inside an ng-if, a child scope) and this controller always share the same fields.
      $scope.sizeForm = { draft: null, error: '' };
      function clampSize(value, fallback) {
        var n = view.integer(value, null, 1);
        return n === null ? fallback : Math.min(HOME_SIZE_MAX, n);
      }
      function storedSize() {
        try { return clampSize(window.localStorage.getItem(HOME_SIZE_KEY), HOME_PAGE_SIZE); } catch (error) { return HOME_PAGE_SIZE; }
      }
      function rememberSize(n) {
        try { window.localStorage.setItem(HOME_SIZE_KEY, String(n)); } catch (error) { /* storage unavailable */ }
      }
      function homeSize(fromAddress) { return clampSize(fromAddress, storedSize()); }
      $scope.listEnabled = !($scope.pageMode === 'home' && window.APP_CONFIG && window.APP_CONFIG.defaultListEnabled === false);
      // What each Search type is called, and what the field says while it is chosen.
      var typeLabels = { quoteRequestId: 'quote request ID', externalId: 'external ID', proposalId: 'proposal ID', text: 'search text' };
      $scope.typeLabel = function() { return typeLabels[$scope.searchBy] || ''; };
      $scope.isExactLookup = function() { return !!view.lookupCriteria($scope.searchTerm, $scope.searchBy); };
      $scope.lookupLabel = function() { return view.lookupCriteria($scope.searchTerm, $scope.searchBy) ? typeLabels[$scope.searchBy] : ''; };

      function capitalize(text) { return text.charAt(0).toUpperCase() + text.slice(1); }

      // The filter boxes suggest the values QuoteData has sent, and accept any value typed in full. The lists are learned
      // from the quotes loaded so far and kept in this browser (they only ever hold values QuoteData itself returned),
      // so they do not shrink to what happens to be among the 25 on screen.
      var FILTER_VALUES_KEY = 'omw-filter-values';
      function readStoredValues() {
        try {
          var saved = JSON.parse(window.localStorage.getItem(FILTER_VALUES_KEY));
          return saved && typeof saved === 'object' ? saved : {};
        } catch (error) { return {}; }
      }
      function storeValues() {
        var saved = {};
        filterKeys.forEach(function(key) { saved[key] = $scope[key + 'Options'].slice(0, 100); });
        try { window.localStorage.setItem(FILTER_VALUES_KEY, JSON.stringify(saved)); } catch (error) { /* storage unavailable */ }
      }
      function addOption(options, value) {
        if (typeof value === 'string' && value.length <= 120 && value.trim() && options.indexOf(value) === -1) {
          options.push(value);
          return true;
        }
        return false;
      }
      (function loadStoredOptions() {
        var saved = readStoredValues();
        filterKeys.forEach(function(key) {
          (angular.isArray(saved[key]) ? saved[key] : []).forEach(function(value) { addOption($scope[key + 'Options'], value); });
          $scope[key + 'Options'].sort();
        });
      }());

      function rememberOptions(rows) {
        var learned = false;
        filterKeys.forEach(function(key) {
          var options = $scope[key + 'Options'];
          var values = rows.map(function(row) { return row[key]; });
          values.push($scope.filters[key]);
          values.forEach(function(value) { if (addOption(options, value)) learned = true; });
          options.sort();
        });
        if (learned) storeValues();
      }

      // A value typed into a filter box is matched to the spelling QuoteData uses (letter case, and the friendly name for a
      // state such as "Failed"); anything else is sent as typed, because the backend may know values this browser has not seen.
      function canonicalFilters() {
        filterKeys.forEach(function(key) {
          var typed = view.text($scope.filters[key]);
          var lower = typed.toLowerCase();
          var match = typed && $scope[key + 'Options'].filter(function(option) {
            return option.toLowerCase() === lower || (key === 'state' && view.stateLabel(option).toLowerCase() === lower);
          })[0];
          $scope.filters[key] = match || typed;
        });
      }

      // Recent searches: the last few exact lookups that found a quote, kept in this browser only.
      var RECENT_KEY = 'omw-recent-searches';
      var searchLabels = ['quoteRequestId', 'externalId', 'proposalId'];
      function readRecent() {
        try {
          var list = JSON.parse(window.localStorage.getItem(RECENT_KEY));
          return (angular.isArray(list) ? list : []).filter(function(item) {
            return item && typeof item.term === 'string' && item.term.length <= 200 && searchLabels.indexOf(item.by) !== -1;
          }).slice(0, 5);
        } catch (error) { return []; }
      }
      function rememberSearch() {
        var term = view.text($scope.searchTerm);
        if (!term || term.length > 200 || !view.lookupCriteria(term, $scope.searchBy)) return;
        var list = $scope.recentSearches.filter(function(item) { return item.term !== term; });
        list.unshift({ term: term, by: $scope.searchBy });
        $scope.recentSearches = list.slice(0, 5);
        try { window.localStorage.setItem(RECENT_KEY, JSON.stringify($scope.recentSearches)); } catch (error) { /* storage unavailable */ }
      }
      $scope.recentSearches = readRecent();
      $scope.useRecent = function(item) {
        $scope.searchTerm = item.term;
        $scope.searchBy = item.by;
        $scope.applyFilters();
      };
      // Choosing what to look up by starts a fresh lookup: the old value and results belong to the old type.
      $scope.useSearchType = function(type) {
        if (type === $scope.searchBy) return;
        cancelSearch();
        $scope.searchBy = type;
        $scope.searchTerm = '';
        $scope.searchError = null;
        $scope.submitted = false;
        $scope.currentPage = 0;
        loader.reset();
        lastQuery = null;
        $location.search({ page: 0, size: $scope.pageSize, searchBy: type });
        $timeout(function() {
          var input = document.getElementById('quote-search');
          if (input) input.focus();
        });
      };

      var loader = view.createLoader($scope, 'quotes', function(page) {
        rememberOptions(page.items);
        if (page.items.length) rememberSearch();
        if ($scope.latestOnly) { homeRows = page.items; homeKey = page.pageSize; }
        // Reflect a server-corrected page without requesting the same results again.
        if (lastQuery.page !== page.currentPage || lastQuery.size !== page.pageSize) {
          lastQuery = angular.extend({}, lastQuery, { page: page.currentPage, size: page.pageSize });
          $location.search(lastQuery).replace();
        }
        if ($scope.latestOnly) refilterHome();
      });

      // ---- Home: filter and page the quotes already loaded, without asking the backend again.
      function sameText(a, b) { return String(a === null || a === undefined ? '' : a).toLowerCase() === String(b).toLowerCase(); }
      function dayOf(value) {
        var date = new Date(value);
        return isNaN(date.getTime()) ? null : view.dateOnly(date);
      }
      function matchesFilters(row, ignoreStatus) {
        var ok = filterKeys.every(function(key) {
          var wanted = view.text($scope.filters[key]);
          if (!wanted) return true;
          // The standing default category is what the request itself asked for, so it is not applied a second time here.
          if (key === 'category' && defaultCategory && sameText(wanted, defaultCategory)) return true;
          return sameText(row[key], wanted) || (key === 'state' && sameText(view.stateLabel(row.state), wanted));
        });
        if (!ok) return false;
        if (!ignoreStatus && $scope.statusFocus && view.groupOf(row.state) !== $scope.statusFocus) return false;
        var from = view.dateOnly($scope.filters.fromDate), to = view.dateOnly($scope.filters.toDate);
        if (!from && !to) return true;
        var day = dayOf(row.createdAt);
        return day !== null && (!from || day >= from) && (!to || day <= to);
      }
      function refilterHome() {
        if (!homeRows) return;
        // The ring always shows every group of the quotes the other filters leave, so another slice can still be picked.
        var scoped = homeRows.filter(function(row) { return matchesFilters(row, true); });
        var rows = $scope.statusFocus ? scoped.filter(function(row) { return matchesFilters(row, false); }) : scoped;
        var pages = Math.ceil(rows.length / HOME_VIEW_SIZE);
        $scope.totalElements = rows.length;
        $scope.totalPages = pages;
        $scope.currentPage = Math.max(0, Math.min($scope.currentPage, pages - 1));
        $scope.quotes = rows.slice($scope.currentPage * HOME_VIEW_SIZE, ($scope.currentPage + 1) * HOME_VIEW_SIZE);
        $scope.kpis = view.summary(scoped);
        $scope.loading = false;
        $scope.error = null;
        $scope.dataReady = true;
      }
      function hideHome() { $scope.quotes = []; $scope.kpis = null; $scope.dataReady = false; }

      function cancelSearch() {
        if (searchTimer) $timeout.cancel(searchTimer);
        searchTimer = null;
      }

      function readQuery() {
        var query = $location.search();
        $scope.currentPage = $scope.latestOnly ? 0 : view.integer(query.page, 0);
        $scope.pageSize = $scope.latestOnly ? homeSize(query.size) : view.integer(query.size, 25, 1);
        $scope.searchTerm = view.text(query.search);
        $scope.searchBy = searchTypes.indexOf(query.searchBy) !== -1 ? query.searchBy : '';
        $scope.filters = {
          fromDate: view.dateInput(query.fromDate),
          toDate: view.dateInput(query.toDate)
        };
        filterKeys.forEach(function(key) { $scope.filters[key] = view.text(query[key]); });
        $scope.statusFocus = '';
        rememberOptions([]);
      }

      function queryString() {
        var query = { page: $scope.isExactLookup() || $scope.latestOnly ? 0 : $scope.currentPage, size: $scope.pageSize };
        var search = view.text($scope.searchTerm);
        if (search) query.search = search;
        if ($scope.searchBy) query.searchBy = $scope.searchBy;
        filterKeys.forEach(function(key) { if ($scope.filters[key]) query[key] = $scope.filters[key]; });
        if ($scope.filters.fromDate) query.fromDate = view.dateOnly($scope.filters.fromDate) || 'invalid';
        if ($scope.filters.toDate) query.toDate = view.dateOnly($scope.filters.toDate) || 'invalid';
        return query;
      }

      function locationQuery() {
        var source = $location.search();
        var query = $scope.latestOnly ? { page: 0, size: homeSize(source.size) } : { page: view.integer(source.page, 0), size: view.integer(source.size, 25, 1) };
        if (searchTypes.indexOf(source.searchBy) !== -1) query.searchBy = source.searchBy;
        ['search'].concat(filterKeys).forEach(function(key) {
          if (view.text(source[key])) query[key] = view.text(source[key]);
        });
        ['fromDate', 'toDate'].forEach(function(key) {
          if (source[key]) query[key] = view.dateOnly(view.dateInput(source[key])) || 'invalid';
        });
        return query;
      }

      function validate() {
        // Asking for nothing is only an error once the person has pressed Search.
        $scope.searchError = $scope.submitted && $scope.searchBy && !view.text($scope.searchTerm)
          ? 'Enter ' + ($scope.searchBy === 'externalId' ? 'an ' : 'a ') + $scope.typeLabel() + '.' : null;
        var hasTerm = !!view.text($scope.searchTerm);
        if (!$scope.listEnabled || (($scope.requireTerm || $scope.lookupOnly) && !hasTerm) || ($scope.requireTerm && !$scope.searchBy)) {
          $scope.validationError = null;
          return false;
        }
        if ($scope.lookupOnly && !$scope.isExactLookup()) {
          if ($scope.searchBy === 'text') $scope.searchError = 'This backend requires a quote request ID, external ID, or proposal ID.';
          $scope.validationError = null;
          return false;
        }
        if ($scope.searchError || $scope.isExactLookup()) {
          $scope.validationError = null;
          return !$scope.searchError;
        }
        var from = view.dateOnly($scope.filters.fromDate);
        var to = view.dateOnly($scope.filters.toDate);
        $scope.validationError =
          ($scope.filters.fromDate !== null && !from) || ($scope.filters.toDate !== null && !to)
          ? 'Enter valid created dates.'
          : from && to && from > to ? 'Created from must be on or before Created to.' : null;
        return !$scope.validationError;
      }

      function request(query) {
        if ($scope.latestOnly) {
          // The newest quotes only: the person's filters are applied to them here, not by the backend.
          var base = { page: 0, size: query.size, sort: 'createdAt,desc' };
          if (defaultCategory) base.category = defaultCategory;
          homeRows = null;
          $scope.statusFocus = '';
          loader.load(base);
          return;
        }
        var criteria = view.lookupCriteria(query.search, query.searchBy);
        if (criteria) {
          loader.load(angular.extend({ page: 0, size: query.size }, criteria));
          return;
        }
        var params = angular.extend({}, query, { sort: 'createdAt,desc' });
        delete params.searchBy;
        if (query.fromDate) params.createdFrom = query.fromDate + 'T00:00:00';
        if (query.toDate) params.createdTo = query.toDate + 'T23:59:59.999';
        delete params.fromDate;
        delete params.toDate;
        loader.load(params);
      }

      function commit(force) {
        cancelSearch();
        canonicalFilters();
        if (!validate()) {
          if ($scope.latestOnly && homeRows) { hideHome(); lastQuery = null; return; }
          loader.reset();
          lastQuery = null;
          // An emptied search drops its value from the address too, so a reload does not bring it back.
          if ($scope.requireTerm) $location.search(queryString()).replace();
          return;
        }
        var query = queryString();
        if (!force && angular.equals(query, lastQuery)) return;
        lastQuery = angular.copy(query);
        $location.search(query);
        if ($scope.latestOnly && !force && homeRows && homeKey === query.size) refilterHome();
        else request(query);
      }

      // How many quotes Home loads: a preset or a number typed in. Asks the backend again, for page 0 of that size.
      $scope.setPageSize = function(value) {
        var n = view.integer(value, null, 1);
        if (!$scope.latestOnly || n === null || n > HOME_SIZE_MAX) {
          $scope.sizeForm.error = 'Enter a whole number from 1 to ' + HOME_SIZE_MAX + '.';
          return false;
        }
        $scope.sizeForm.error = '';
        rememberSize(n);
        if (n === $scope.pageSize) return true;
        $scope.pageSize = n;
        $scope.applyFilters();
        return true;
      };
      $scope.isPresetSize = function() { return $scope.sizeChoices.indexOf($scope.pageSize) !== -1; };
      // The "Quotes to load" pop-up: circles sized by their number. Choosing one loads at once and closes the pop-up.
      $scope.sizeForm.open = false;
      $scope.toggleSizeMenu = function() { $scope.sizeForm.open ? $scope.closeSizeMenu() : $scope.openSizeMenu(); };
      // The hero card clips what overflows it, so the pop-up is fixed to the screen and placed under the button.
      function placeSizeMenu() {
        var opener = document.getElementById('size-open');
        if (!opener || window.innerWidth < 576) { $scope.sizeForm.pos = {}; return; }
        var box = opener.getBoundingClientRect();
        $scope.sizeForm.pos = { top: Math.round(box.bottom + 10) + 'px', right: Math.max(16, Math.round(window.innerWidth - box.right)) + 'px' };
      }
      function onViewportChange() { $scope.$evalAsync(placeSizeMenu); }
      function watchViewport(on) {
        var method = on ? 'addEventListener' : 'removeEventListener';
        window[method]('resize', onViewportChange);
        window[method]('scroll', onViewportChange, true);
        // Escape closes the pop-up even before focus has moved into it.
        document[method]('keydown', onEscape);
      }
      function onEscape(event) {
        if (event.key === 'Escape' && $scope.sizeForm.open && !event.defaultPrevented) $scope.$evalAsync($scope.closeSizeMenu);
      }
      $scope.$on('$destroy', function() { watchViewport(false); });
      $scope.openSizeMenu = function() {
        placeSizeMenu();
        watchViewport(true);
        $scope.sizeForm.open = true;
        $scope.sizeForm.draft = $scope.pageSize;
        $scope.sizeForm.error = '';
        $timeout(function() {
          var target = document.querySelector('#size-pop .qm-dial-face');
          if (target) target.focus({ preventScroll: true });
        });
      };
      $scope.closeSizeMenu = function() {
        watchViewport(false);
        $scope.sizeForm.open = false;
        $timeout(function() {
          var opener = document.getElementById('size-open');
          if (opener) opener.focus({ preventScroll: true });
        });
      };
      $scope.sizeKeydown = function(event) {
        if (event.key === 'Escape' && $scope.sizeForm.open) { event.preventDefault(); event.stopPropagation(); $scope.closeSizeMenu(); }
      };
      // The dial and its number box edit a draft; "Load" (or Enter) asks for it. A quick size loads at once.
      $scope.setDraft = function(value) { $scope.sizeForm.draft = value; $scope.sizeForm.error = ''; };
      $scope.commitDraft = function() { if ($scope.setPageSize($scope.sizeForm.draft)) $scope.closeSizeMenu(); };
      function draftCount() {
        var n = view.integer($scope.sizeForm.draft, null, 1);
        return n === null || n > HOME_SIZE_MAX ? null : n;
      }
      // What the Load button says after "Load": the number, or nothing while the draft is not a usable number.
      $scope.draftLabel = function() { var n = draftCount(); return n === null ? '' : String(n); };

      $scope.applyFilters = function() {
        $scope.currentPage = 0;
        commit(false);
      };
      $scope.submitSearch = function() {
        $scope.submitted = true;
        $scope.applyFilters();
      };
      $scope.clearFilters = function() {
        $scope.searchTerm = '';
        $scope.submitted = false;
        $scope.filters = { state: '', designStatus: '', category: '', channelType: '', fromDate: null, toDate: null };
        $scope.statusFocus = '';
        $scope.currentPage = 0;
        commit(!!($scope.validationError || $scope.searchError));
        if ($scope.latestOnly) refilterHome();
      };
      $scope.onSearchChange = function() {
        cancelSearch();
        $scope.submitted = false;
        $scope.searchError = null;
        searchTimer = $timeout(function() {
          searchTimer = null;
          $scope.applyFilters();
        }, 300);
      };
      $scope.refresh = function() {
        if (searchTimer) $scope.currentPage = 0;
        $scope.statusFocus = '';
        commit(true);
      };
      $scope.goToPage = function(page) {
        if (view.integer(page, null) === null || page >= $scope.totalPages || page === $scope.currentPage) return;
        $scope.currentPage = page;
        if ($scope.latestOnly) { refilterHome(); return; }
        commit(false);
      };
      $scope.activeFilterChips = function() {
        var chips = [];
        var labels = { state: 'State', designStatus: 'Design', category: 'Category', channelType: 'Channel' };
        if (view.text($scope.searchTerm)) chips.push({
          key: 'search', label: ($scope.isExactLookup() ? capitalize($scope.lookupLabel()) + ': ' : 'Search: ') + view.text($scope.searchTerm)
        });
        if ($scope.isExactLookup()) {
          if (!angular.equals(chips, filterChips)) filterChips = chips;
          return filterChips;
        }
        filterKeys.forEach(function(key) {
          if ($scope.filters[key]) chips.push({ key: key, label: labels[key] + ': ' +
            (key === 'state' ? view.stateLabel($scope.filters[key]) : $scope.filters[key]) });
        });
        if ($scope.latestOnly && $scope.statusFocus) chips.push({ key: 'status', label: 'Status: ' + $scope.statusLabel($scope.statusFocus) });
        if (view.dateOnly($scope.filters.fromDate)) chips.push({ key: 'fromDate', label: 'From: ' + view.dateOnly($scope.filters.fromDate) });
        if (view.dateOnly($scope.filters.toDate)) chips.push({ key: 'toDate', label: 'To: ' + view.dateOnly($scope.filters.toDate) });
        if (!angular.equals(chips, filterChips)) filterChips = chips;
        return filterChips;
      };
      $scope.hasActiveFilters = function() { return $scope.activeFilterChips().length > 0; };
      // The chips under the Filters button list what the person applied. The standing default category is not one of them:
      // it already sits in the Category box inside the panel, so it is left out until the person changes it.
      var shownChips = [];
      $scope.shownFilterChips = function() {
        var chips = $scope.activeFilterChips().filter(function(chip) {
          return !(chip.key === 'category' && defaultCategory && $scope.filters.category === defaultCategory);
        });
        if (!angular.equals(chips, shownChips)) shownChips = chips;
        return shownChips;
      };
      $scope.removeFilterChip = function(key) {
        if (key === 'search') {
          $scope.searchTerm = '';
        }
        else if (key === 'status') { $scope.showAllStatuses(); return; }
        else $scope.filters[key] = key === 'fromDate' || key === 'toDate' ? null : '';
        $scope.applyFilters();
      };
      $scope.$on('$routeUpdate', function() {
        if ($location.path() !== '/quotes' && $location.path() !== '/search') return;
        var query = locationQuery();
        if (angular.equals(query, lastQuery)) return;
        cancelSearch();
        readQuery();
        lastQuery = angular.copy(query);
        if (!validate()) { if ($scope.latestOnly && homeRows) hideHome(); else loader.reset(); return; }
        if ($scope.latestOnly && homeRows && homeKey === query.size) refilterHome();
        else request(query);
      });
      $scope.$on('$destroy', function() {
        cancelSearch();
      });
      listenForStatusLift();
      readQuery();
      // The default list (opened with no search or filter in the address) starts with the configured category. It is an
      // ordinary Category filter: it shows in the menu and as a chip, and a person can change or clear it.
      var defaultCategory = window.APP_CONFIG && typeof window.APP_CONFIG.defaultCategory === 'string' ? window.APP_CONFIG.defaultCategory.trim() : '';
      var untouched = ['search', 'searchBy', 'state', 'designStatus', 'category', 'channelType', 'fromDate', 'toDate'].every(function(key) {
        return view.text($location.search()[key]) === '';
      });
      if (defaultCategory && $scope.listEnabled && !$scope.requireTerm && !$scope.lookupOnly && untouched) {
        $scope.filters.category = defaultCategory;
        rememberOptions([]);
      }
      commit(true);
    }
  ]);
