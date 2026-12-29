<x-filament-panels::page>
    <ship-log
        mode="inline"
        theme="class"
        @if (\Illuminate\Support\Facades\Route::has('shiplog.feed'))
            src="{{ route('shiplog.feed') }}"
        @endif
        signature="{{ \Ysfkaya\ShipLog\Facades\ShipLog::signature() }}"
        storage-key="{{ \Illuminate\Support\Str::slug(config('app.name', 'app')) }}"
        empty-text="{{ __('shiplog::shiplog.timeline.empty') }}"
        error-text="{{ __('shiplog::shiplog.timeline.error') }}"
        new-text="{{ __('shiplog::shiplog.timeline.new') }}"
        yanked-text="{{ __('shiplog::shiplog.timeline.yanked') }}"
    ></ship-log>
</x-filament-panels::page>
