package br.com.camarao.closing;

import br.com.camarao.shared.*;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.Clock;
import java.util.Map;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;

@Component
public class PeriodGuard {
    private final Sql sql;
    private final Clock clock;
    public PeriodGuard(Sql sql,Clock clock) { this.sql=sql;this.clock=clock; }
    public LocalDateTime now() { return LocalDateTime.ofInstant(clock.instant(),ZoneOffset.UTC).truncatedTo(java.time.temporal.ChronoUnit.MICROS); }
    // Caller must own a transaction. Lock is retained until the entire command commits.
    public Mono<LocalDateTime> lock() {
        return sql.one("SELECT id FROM business_guard WHERE id=1 FOR UPDATE",Map.of())
            .switchIfEmpty(Mono.error(new IllegalStateException("Controle de períodos não inicializado.")))
            .map(ignored -> now());
    }
    Mono<Map<String,Object>> reopened(LocalDate day) {
        return sql.one("""
            SELECT c.id,c.date_to FROM period_closures c
            JOIN period_reopenings r ON r.closure_id=c.id
            WHERE c.date_from<=:day AND c.date_to>=:day
            ORDER BY r.reopened_at DESC,c.id DESC LIMIT 1
            """,Map.of("day",day));
    }

    public Mono<LocalDateTime> requireOpenDay() {
        return lock().flatMap(now -> {
            var day=ClosingSchedule.day(now);
            return sql.one("SELECT id FROM active_period_closures WHERE date_from<=:day AND date_to>=:day LIMIT 1",Map.of("day",day))
                .flatMap(row -> Mono.<LocalDateTime>error(Rules.conflict("O dia "+day+" está fechado. Reabra o período para lançar hoje.")))
                .switchIfEmpty(Mono.defer(() -> {
                    if (!ClosingSchedule.reachedCutoff(now)) return Mono.just(now);
                    return reopened(day).map(row -> now)
                        .switchIfEmpty(Mono.error(Rules.conflict("Aguarde o fechamento automático iniciado às 23h59 antes de reabrir o dia.")));
                }));
        });
    }
}
