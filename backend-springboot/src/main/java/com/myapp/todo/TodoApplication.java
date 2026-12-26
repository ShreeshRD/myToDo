package com.myapp.todo;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import java.util.Locale;
import java.util.Map;

@SpringBootApplication
public class TodoApplication {
	@org.springframework.context.annotation.Bean
	java.time.Clock workClock() { return java.time.Clock.systemUTC(); }

	public static void main(String[] args) {
		String database = System.getProperty("os.name").toLowerCase(Locale.ROOT).startsWith("windows")
				? "D:/My Docs/todo.db" : "/run/media/arch/HDD/My Docs/todo.db";
		SpringApplication application = new SpringApplication(TodoApplication.class);
		application.setDefaultProperties(Map.of("todo.prod.database", database));
		application.run(args);
	}

}
